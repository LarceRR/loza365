import { expect, test } from "@playwright/test";

const api = "http://127.0.0.1:3999";

const profiles = [
  { id: "U1", fullName: "Иван Иванов", role: "CLIENT" },
  { id: "U2", fullName: "Мария Петрова", role: "CLIENT" },
  { id: "U3", fullName: "Алексей Смирнов", role: "CLIENT" },
  { id: "U4", fullName: "Елена Соколова", role: "CLIENT" },
  { id: "M1", fullName: "Анна Орлова", role: "MANAGER" },
  { id: "M2", fullName: "Дмитрий Ведров", role: "MANAGER" },
];

test("login separates clients and managers into two flex profile panels", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(`${api}/auth/test-profiles`, (route) => route.fulfill({ json: profiles }));

  await page.goto("/login");

  const clientPanel = page.getByRole("region", { name: "Выберите профиль клиента" });
  const managerPanel = page.getByRole("region", { name: "Выберите профиль менеджера" });

  await expect(clientPanel).toBeVisible();
  await expect(managerPanel).toBeVisible();
  await expect(clientPanel.getByRole("button")).toHaveCount(4);
  await expect(managerPanel.getByRole("button")).toHaveCount(2);
  await expect(page.getByText("ТЕСТОВЫЙ СТЕНД")).toHaveCount(0);
  await expect(page.getByText("Кабинет поддержки")).toHaveCount(0);
  await expect(page.locator("header")).toHaveCount(0);

  const clientList = page.getByTestId("client-profiles");
  const managerList = page.getByTestId("manager-profiles");

  await expect.poll(() => clientList.evaluate((element) => getComputedStyle(element).display)).toBe("flex");
  await expect.poll(() => clientList.evaluate((element) => getComputedStyle(element).flexWrap)).toBe("wrap");
  await expect.poll(() => managerList.evaluate((element) => getComputedStyle(element).display)).toBe("flex");

  const firstClient = await clientList.getByRole("button").nth(0).boundingBox();
  const secondClient = await clientList.getByRole("button").nth(1).boundingBox();
  const firstManager = await managerList.getByRole("button").nth(0).boundingBox();
  const secondManager = await managerList.getByRole("button").nth(1).boundingBox();
  const clientPanelBox = await clientPanel.boundingBox();
  const managerPanelBox = await managerPanel.boundingBox();

  expect(firstClient).not.toBeNull();
  expect(secondClient).not.toBeNull();
  expect(firstManager).not.toBeNull();
  expect(secondManager).not.toBeNull();
  expect(clientPanelBox).not.toBeNull();
  expect(managerPanelBox).not.toBeNull();

  // Profile buttons form two columns and wrap into additional rows.
  expect(Math.abs((firstClient?.y ?? 0) - (secondClient?.y ?? 0))).toBeLessThan(1);
  expect((firstClient?.x ?? 0)).toBeLessThan(secondClient?.x ?? 0);
  expect(Math.abs((firstManager?.y ?? 0) - (secondManager?.y ?? 0))).toBeLessThan(1);
  expect((firstManager?.x ?? 0)).toBeLessThan(secondManager?.x ?? 0);

  // The client panel is on the left and the manager panel is on the right.
  expect(Math.abs((clientPanelBox?.y ?? 0) - (managerPanelBox?.y ?? 0))).toBeLessThan(1);
  expect((clientPanelBox?.x ?? 0)).toBeLessThan(managerPanelBox?.x ?? 0);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileClientBox = await clientPanel.boundingBox();
  const mobileManagerBox = await managerPanel.boundingBox();
  const bodyWidth = await page.locator("body").evaluate((element) => element.scrollWidth);

  expect(mobileClientBox).not.toBeNull();
  expect(mobileManagerBox).not.toBeNull();
  expect((mobileManagerBox?.y ?? 0)).toBeGreaterThan(mobileClientBox?.y ?? 0);
  expect(bodyWidth).toBeLessThanOrEqual(390);
});
