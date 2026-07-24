import { expect, test } from "@playwright/test";

const TRANSPARENT_64_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAJ0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAIB3A0BAAAGP8slRAAAAAElFTkSuQmCC",
  "base64",
);

test.describe("Java 玩家皮肤导入", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop");
    const textureMetadata = Buffer.from(
      JSON.stringify({
        textures: { SKIN: { metadata: { model: "slim" } } },
      }),
    ).toString("base64");
    await page.route(
      "https://playerdb.co/api/player/minecraft/Test_Player",
      (route) =>
        route.fulfill({
          json: {
            success: true,
            data: {
              player: {
                username: "Test_Player",
                skin_texture:
                  "https://textures.minecraft.net/texture/abcdef123456",
                properties: [{ name: "textures", value: textureMetadata }],
              },
            },
          },
        }),
    );
    await page.route(
      "https://textures.minecraft.net/texture/abcdef123456",
      (route) =>
        route.fulfill({
          body: TRANSPARENT_64_PNG,
          contentType: "image/png",
        }),
    );
  });

  test("通过玩家 ID 导入官方皮肤并应用 Slim 体型", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("导入", { exact: true }).click();
    await page.getByLabel("Java 版玩家 ID 或 UUID").fill("Test_Player");
    await page.getByRole("button", { name: "获取 Java 版玩家皮肤" }).click();

    await expect(
      page.getByText("已导入 Test_Player 的 Java 版皮肤"),
    ).toBeVisible();
    await expect(
      page.getByLabel("3D 角色体型").getByRole("button", { name: "Alex" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("Java 玩家导入窄屏布局", () => {
  test.beforeEach(({ page }, testInfo) => {
    void page;
    test.skip(testInfo.project.name !== "mobile");
  });

  test("导入表单保持在手机视口内", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("导入", { exact: true }).click();
    const form = page.getByLabel("Java 版玩家 ID 或 UUID");
    await expect(form).toBeVisible();

    const bounds = await form
      .locator("xpath=ancestor::form")
      .evaluate((element) => element.getBoundingClientRect().toJSON());
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );

    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(viewportWidth);
    expect(scrollWidth).toBeLessThanOrEqual(viewportWidth);
  });
});
