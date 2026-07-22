import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.describe("桌面工作台", () => {
  test.beforeEach(({ page }, testInfo) => {
    void page;
    test.skip(testInfo.project.name !== "desktop");
  });

  test("绘制同帧更新 3D、导入导出并恢复草稿", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("SkinPilot", { exact: true })).toBeVisible();
    await expect(page.getByLabel("像素编辑器")).toBeVisible();
    await expect(page.getByLabel("三维皮肤预览")).toBeVisible();
    await expect(page.getByLabel("AI 像素设计搭档")).toBeVisible();

    const textureRevision = page.getByTestId("texture-revision");
    const beforeRevision = await textureRevision.textContent();
    await page.getByLabel("RGBA 十六进制颜色").fill("#FF00FFFF");
    await page.getByTestId("skin-editor-canvas").click({
      position: { x: 24, y: 24 },
    });
    await expect(textureRevision).not.toHaveText(beforeRevision ?? "");

    await page.waitForTimeout(650);
    const firstDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出 64×64 PNG 皮肤" }).click();
    const exported = await firstDownload;
    const exportedPath = await exported.path();
    expect(exportedPath).not.toBeNull();
    const exportedBytes = await readFile(exportedPath!);
    expect(exportedBytes.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(exportedBytes.readUInt32BE(16)).toBe(64);
    expect(exportedBytes.readUInt32BE(20)).toBe(64);
    expect(exportedBytes[25]).toBe(6); // RGBA PNG color type

    await page.locator("details.new-menu > summary").click();
    await page.getByRole("button", { name: /空白皮肤/ }).click();
    await page
      .getByLabel("导入 64×64 PNG 皮肤", { exact: true })
      .setInputFiles(exportedPath!);
    await expect(page.getByText(/已导入/)).toBeVisible();

    await page.waitForTimeout(650);
    await page.reload();
    await expect(page.getByText("SkinPilot", { exact: true })).toBeVisible();
    await page.waitForTimeout(700);
    const restoredDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出 64×64 PNG 皮肤" }).click();
    const restoredPath = await (await restoredDownload).path();
    expect(restoredPath).not.toBeNull();
    expect(await readFile(restoredPath!)).toEqual(exportedBytes);

    const previewModelSwitch = page.locator(".preview-model-switch");
    await previewModelSwitch.getByRole("button", { name: "Alex" }).click();
    await expect(
      previewModelSwitch.getByRole("button", { name: "Alex" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("主界面通过自动无障碍扫描", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("像素编辑器")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .disableRules(["color-contrast-enhanced"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("可在独立部位 3D 中直接绘制并整笔撤销", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "部位 3D" }).click();

    const editor = page.getByTestId("part-3d-editor");
    await expect(editor).toBeVisible();
    await page
      .getByRole("group", { name: "部位 3D 视角" })
      .getByRole("button", { name: "正面视角" })
      .click();
    await expect(
      page
        .getByRole("group", { name: "部位 3D 视角" })
        .getByRole("button", { name: "正面视角" }),
    ).toHaveAttribute("aria-pressed", "true");

    const revision = page.getByTestId("texture-revision");
    const beforeRevision = await revision.textContent();
    await page.waitForTimeout(500);
    await editor.locator("canvas").click();

    await expect(revision).not.toHaveText(beforeRevision ?? "");
    const undo = page.getByRole("button", { name: "撤销", exact: true });
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(revision).toHaveText(/REV/);
  });

  test("编辑器底栏在各宽度下不重叠或裁切颜色", async ({ page }) => {
    await page.goto("/");

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1200, height: 800 },
      { width: 921, height: 760 },
      { width: 720, height: 800 },
      { width: 390, height: 844 },
      { width: 360, height: 780 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.locator(".editor-footer")).toBeVisible();

      const colorMetrics = await page
        .locator(".recent-colors")
        .evaluate((element) => ({
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          rect: element.getBoundingClientRect().toJSON(),
        }));
      const brushRect = await page
        .locator(".brush-controls")
        .evaluate((element) => element.getBoundingClientRect().toJSON());

      expect(colorMetrics.scrollWidth).toBeLessThanOrEqual(
        colorMetrics.clientWidth + 1,
      );
      expect(rectanglesOverlap(colorMetrics.rect, brushRect)).toBe(false);
    }
  });

  test("部位 3D 控件在桌面与窄屏都留在画布内且互不遮挡", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "部位 3D" }).click();
    await expect(page.getByTestId("part-3d-editor")).toBeVisible();

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
      { width: 360, height: 780 },
    ]) {
      await page.setViewportSize(viewport);
      const [modes, views, badge, coordinates, editor] = await Promise.all([
        page
          .getByRole("group", { name: "3D 交互方式" })
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .getByRole("group", { name: "部位 3D 视角" })
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .locator(".canvas-badge")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .locator(".part-3d-coordinate")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .getByTestId("part-3d-editor")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
      ]);

      expect(rectanglesOverlap(modes, badge)).toBe(false);
      expect(rectanglesOverlap(modes, views)).toBe(false);
      expect(rectanglesOverlap(views, coordinates)).toBe(false);
      expect(rectangleInside(modes, editor)).toBe(true);
      expect(rectangleInside(views, editor)).toBe(true);
      expect(rectangleInside(badge, editor)).toBe(true);
      expect(rectangleInside(coordinates, editor)).toBe(true);
    }
  });

  test("手机新建菜单保持在视口内", async ({ page }) => {
    await page.goto("/");

    for (const width of [719, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.locator('summary[aria-label="新建皮肤"]').click();
      const menuRect = await page
        .locator(".new-menu-popover")
        .evaluate((element) => element.getBoundingClientRect().toJSON());
      const pageWidth = await page.evaluate(
        () => document.documentElement.scrollWidth,
      );

      expect(menuRect.left).toBeGreaterThanOrEqual(0);
      expect(menuRect.right).toBeLessThanOrEqual(width);
      expect(pageWidth).toBe(width);
      await page.locator('summary[aria-label="新建皮肤"]').click();
    }
  });
});

test.describe("平板 AI 侧栏", () => {
  test.beforeEach(({ page }, testInfo) => {
    void page;
    test.skip(testInfo.project.name !== "tablet");
  });

  test("在 1024px 以抽屉打开并展示 BYOK 隐私边界", async ({ page }) => {
    await page.goto("/");
    const panel = page.getByLabel("AI 像素设计搭档");
    const closedBox = await panel.boundingBox();
    expect(closedBox?.x).toBeGreaterThanOrEqual(1024);

    await page.getByRole("button", { name: "打开 AI 设计搭档" }).click();
    await expect(panel).toBeVisible();
    await expect
      .poll(async () => (await panel.boundingBox())?.x ?? 2000)
      .toBeLessThan(1024);

    await page.getByRole("button", { name: "打开 AI 连接设置" }).click();
    await expect(
      page.getByRole("dialog", { name: "AI 连接设置" }),
    ).toContainText("密钥只写入本标签页的 sessionStorage");
    await expect(
      page.getByRole("dialog", { name: "AI 连接设置" }),
    ).toContainText("多角度皮肤联系表会发送给你选择的模型服务");
    await expect(
      page.getByRole("dialog", { name: "AI 连接设置" }),
    ).toContainText("Responses API");
    await expect(
      page.getByRole("dialog", { name: "AI 连接设置" }),
    ).toContainText("必须选择同时支持视觉（图片）输入和函数工具调用的模型");
    await expect(
      page.getByRole("dialog", { name: "AI 连接设置" }),
    ).not.toContainText("Gateway");
  });
});

test.describe("手机全屏标签", () => {
  test.beforeEach(({ page }, testInfo) => {
    void page;
    test.skip(testInfo.project.name !== "mobile");
  });

  test("390px 下绘制、3D、AI 三个标签保留完整功能并尊重减弱动态", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByLabel("像素编辑器")).toBeVisible();
    await expect(page.getByLabel("三维皮肤预览")).toBeHidden();

    await page.getByRole("tab", { name: "3D" }).click();
    await expect(page.getByLabel("三维皮肤预览")).toBeVisible();
    await expect(page.getByText(/拖拽旋转/)).toBeVisible();

    await page.getByRole("tab", { name: "AI" }).click();
    await expect(page.getByLabel("AI 像素设计搭档")).toBeVisible();
    await expect(page.getByText("尚未连接模型服务")).toBeVisible();

    const transitionDuration = await page
      .getByLabel("AI 像素设计搭档")
      .evaluate((element) => getComputedStyle(element).transitionDuration);
    expect(["0s", "0.00001s", "0.01ms"]).toContain(transitionDuration);
  });

  test("窄屏 3D 控件互不重叠并保持在预览区域内", async ({ page }) => {
    await page.goto("/");

    for (const viewport of [
      { width: 701, height: 805 },
      { width: 390, height: 844 },
      { width: 360, height: 780 },
    ]) {
      await page.setViewportSize(viewport);
      await page.getByRole("tab", { name: "3D" }).click();

      const [views, modes, revision, preview] = await Promise.all([
        page
          .getByRole("group", { name: "预设视角" })
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .getByRole("group", { name: "预览动作" })
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .getByTestId("texture-revision")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .locator(".embedded-preview")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
      ]);

      expect(rectanglesOverlap(views, revision)).toBe(false);
      expect(rectanglesOverlap(views, modes)).toBe(false);
      expect(rectangleInside(views, preview)).toBe(true);
      expect(rectangleInside(modes, preview)).toBe(true);
      expect(rectangleInside(revision, preview)).toBe(true);
    }
  });
});

type Rect = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

function rectanglesOverlap(left: Rect, right: Rect): boolean {
  return (
    Math.min(left.right, right.right) - Math.max(left.left, right.left) > 1 &&
    Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > 1
  );
}

function rectangleInside(child: Rect, parent: Rect): boolean {
  return (
    child.left >= parent.left - 1 &&
    child.top >= parent.top - 1 &&
    child.right <= parent.right + 1 &&
    child.bottom <= parent.bottom + 1
  );
}
