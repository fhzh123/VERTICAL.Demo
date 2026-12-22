import { test as base } from "@playwright/test";
import { installApiMock, type ApiMock, type MockOptions } from "./helpers/api-mock";

type Fixtures = {
  api: ApiMock;
  mockOptions: MockOptions;
};

export const test = base.extend<Fixtures>({
  mockOptions: [{}, { option: true }],
  api: async ({ page, mockOptions }, use) => {
    const api = await installApiMock(page, mockOptions);
    await use(api);
  },
});

export { expect } from "@playwright/test";
