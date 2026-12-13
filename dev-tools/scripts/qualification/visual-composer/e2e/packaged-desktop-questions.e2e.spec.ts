import {test} from "@playwright/test";
import {DESKTOP_QUESTION_WORKFLOW_TITLE} from "../desktop-question-workflow-profile";
import {runDesktopQuestionJourney} from "./desktop-question-journey";
test.use({trace: "off", screenshot: "off", video: "off"});
test(DESKTOP_QUESTION_WORKFLOW_TITLE, async ({}, info) => {
  test.setTimeout(450_000);
  await runDesktopQuestionJourney(info);
});
