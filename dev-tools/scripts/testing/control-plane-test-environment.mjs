/** Keep Node's internal test-worker state out of nested controller commands. */
export function createControlPlaneTestEnvironment(environ, temporary) {
  const environment = { ...environ, TEMP: temporary, TMP: temporary };
  delete environment.NODE_TEST_CONTEXT;
  return environment;
}
