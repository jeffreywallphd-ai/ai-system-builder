import {composeHeadlessSystemOperationSteps} from "./headlessSystemOperationStep";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

import {invokeOriginalSystemTask, type OriginalSystemTaskCapture, type RetainOriginalSystemTask} from "./originalSystemTaskInvocation";

type Configuration = Parameters<typeof composeHeadlessSystemOperationSteps>[0];
type Reply = Awaited<ReturnType<ReturnType<typeof composeHeadlessSystemOperationSteps>["run"]>>;
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unconfirmed = {ok: false, code: "headless.operation-unconfirmed"} as const;

/** One host admission fence and actual request/publication drain. Idle replies
 * need no globally retained owner: their closed fence denies a later publisher.
 * All actual sends retain the original one-use owner and permission proof. */
export function composeHeadlessSystemOperationDispatch(retainOriginalInvocation?: RetainOriginalSystemTask) {
  const jobs = new Set<Promise<unknown>>(); let closed = false;
  async function track<T>(task: Promise<T>): Promise<T> {
    jobs.add(task); try {return await task;} finally {jobs.delete(task);}
  }
  return Object.freeze({
    run(rawRequest: unknown, rawQuery: unknown, configuration: Configuration, check: () => boolean): Promise<Reply> {
      let live = true;
      const current = () => live = live && !closed && isHeadlessReadCurrent(check);
      if (!current()) return Promise.resolve({result: forbidden});
      const execute = async (originalCapture?: OriginalSystemTaskCapture): Promise<Reply> => {
        let steps: ReturnType<typeof composeHeadlessSystemOperationSteps> | undefined, dispatched = false;
        try {
          steps = composeHeadlessSystemOperationSteps(configuration);
          if (!current()) {steps.closeAdmission(); return {result: forbidden};}
          dispatched = true;
          const result = await steps.run(rawRequest, rawQuery, current, originalCapture);
          const original = steps;
          if (!result.publishIfCurrent) {original.closeAdmission(); await original.waitForIdle(); return result;}
          const publish = result.publishIfCurrent;
          let attempted = false;
          return {result: result.result, publishIfCurrent(send) {
            if (attempted || !current()) return Promise.resolve(false);
            attempted = true;
            return track((async () => {
              try {return current() && await publish(send);}
              finally {original.closeAdmission(); await original.waitForIdle();}
            })());
          }};
        } catch {
          steps?.closeAdmission(); await steps?.waitForIdle();
          return {result: dispatched && current() ? unconfirmed : forbidden};
        }
      };
      return track(invokeOriginalSystemTask(retainOriginalInvocation, {isCurrent: () => !closed, invoke: execute})
        .catch(() => ({result: unconfirmed})));
    },
    closeAdmission() {closed = true;},
    async waitForIdle() {await Promise.allSettled([...jobs]);},
  });
}
