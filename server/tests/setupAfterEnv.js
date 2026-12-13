// Expected failures (a fake AI error, a failed analysis) are logged by the app. Keep the test output readable.
jest.spyOn(console, 'error').mockImplementation(() => {});
jest.spyOn(console, 'warn').mockImplementation(() => {});