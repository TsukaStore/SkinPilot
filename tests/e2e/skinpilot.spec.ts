import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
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
    await page.locator('summary[aria-label="导出"]').click();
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

    await page.locator('summary[aria-label="新建皮肤"]').click();
    await page.getByRole("button", { name: "空白皮肤 从透明画布开始" }).click();
    await page
      .getByLabel("导入 PNG 皮肤", { exact: true })
      .setInputFiles(exportedPath!);
    await expect(page.getByText(/已导入/)).toBeVisible();

    await waitForPersistedProject(page, {
      skinPngBase64: exportedBytes.toString("base64"),
    });
    await page.reload();
    await expect(page.getByText("SkinPilot", { exact: true })).toBeVisible();
    await page.waitForTimeout(700);
    await page.locator('summary[aria-label="导出"]').click();
    const restoredDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出 64×64 PNG 皮肤" }).click();
    const restoredPath = await (await restoredDownload).path();
    expect(restoredPath).not.toBeNull();
    expect(await readFile(restoredPath!)).toEqual(exportedBytes);

    const previewModelSwitch = page.getByLabel("3D 角色体型");
    await previewModelSwitch.getByRole("button", { name: "Alex" }).click();
    await expect(
      previewModelSwitch.getByRole("button", { name: "Alex" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("128×128 HD 皮肤贯通 UV、3D、PNG 与基岩版导出", async ({ page }) => {
    await page.goto("/");
    await page.locator('summary[aria-label="新建皮肤"]').click();
    await page
      .getByRole("button", {
        name: "HD 空白皮肤 128×128 · 基岩版高清规格",
      })
      .click();

    await expect(
      page.getByRole("button", { name: "128×128 UV" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "128×128 UV" }).click();
    await expect(page.getByLabel("128×128 皮肤 UV 像素画布")).toBeVisible();
    await page.getByRole("button", { name: "部位 3D" }).click();
    await expect(page.getByTestId("part-3d-editor")).toBeVisible({
      timeout: 15_000,
    });
    await expectCanvasScreenshotNonBlank(
      page,
      page.getByTestId("part-3d-editor").locator("canvas"),
    );

    await page.locator('summary[aria-label="导出"]').click();
    const pngDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出 128×128 PNG 皮肤" }).click();
    const pngPath = await (await pngDownload).path();
    expect(pngPath).not.toBeNull();
    const pngBytes = await readFile(pngPath!);
    expect(pngBytes.readUInt32BE(16)).toBe(128);
    expect(pngBytes.readUInt32BE(20)).toBe(128);

    await page.locator('summary[aria-label="导出"]').click();
    const packDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出基岩版皮肤包" }).click();
    const packPath = await (await packDownload).path();
    expect(packPath).not.toBeNull();
    const packBytes = await readFile(packPath!);
    expect(packBytes.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(packBytes.includes(Buffer.from("geometry.humanoid.custom"))).toBe(
      true,
    );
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
    await expect(editor).toBeVisible({ timeout: 15_000 });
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

  test("单独部位切换编辑层后仍按真实透明度显示外套层", async ({ page }) => {
    await page.goto("/");
    await page.locator('summary[aria-label="新建皮肤"]').click();
    await page.getByRole("button", { name: "空白皮肤 从透明画布开始" }).click();
    await page.getByRole("button", { name: "外套层" }).click();
    await page.getByLabel("RGBA 十六进制颜色").fill("#F04432FF");
    await page.getByTestId("tool-fill").click();

    const partCanvas = page.getByTestId("skin-editor-canvas");
    await partCanvas.click({ position: { x: 90, y: 90 } });
    const activePartStats = await canvasColorStats(page, partCanvas);
    expect(activePartStats.redPixels).toBeGreaterThan(500);

    await page.getByRole("button", { name: "基础层" }).click();
    const passivePartStats = await canvasColorStats(page, partCanvas);
    expect(passivePartStats.redPixels).toBeGreaterThanOrEqual(
      activePartStats.redPixels * 0.8,
    );

    await page.getByRole("button", { name: "部位 3D" }).click();
    const editor = page.getByTestId("part-3d-editor");
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await page
      .getByRole("group", { name: "部位 3D 视角" })
      .getByRole("button", { name: "正面视角" })
      .click();
    await page.waitForTimeout(600);
    const passive3DStats = await canvasColorStats(
      page,
      editor.locator("canvas"),
    );

    await page.getByRole("button", { name: "外套层" }).click();
    await page.waitForTimeout(200);
    const active3DStats = await canvasColorStats(
      page,
      editor.locator("canvas"),
    );
    expect(active3DStats.redPixels).toBeGreaterThan(100);
    expect(passive3DStats.redPixels).toBeGreaterThanOrEqual(
      active3DStats.redPixels * 0.8,
    );
  });

  test("最近一次修改可打开双 3D Diff 预览", async ({ page }) => {
    await page.goto("/");
    const diffToggle = page.getByRole("button", {
      name: "打开修改前后对比",
    });
    await expect(diffToggle).toBeDisabled({ timeout: 15_000 });

    await page.getByLabel("RGBA 十六进制颜色").fill("#E36F45FF");
    await page.getByTestId("skin-editor-canvas").click({
      position: { x: 24, y: 24 },
    });
    await expect(diffToggle).toBeEnabled();
    await diffToggle.click();

    const before = page.getByLabel("改动前 3D 预览");
    const after = page.getByLabel("改动后 3D 预览");
    await expect(before).toBeVisible();
    await expect(after).toBeVisible();
    await expect(page.getByText("1 个像素变化", { exact: true })).toBeVisible();

    const viewSwitch = page.getByRole("group", { name: "Diff 预览视角" });
    await viewSwitch.getByRole("button", { name: "正面视角" }).click();
    await expect(
      viewSwitch.getByRole("button", { name: "正面视角" }),
    ).toHaveAttribute("aria-pressed", "true");

    const [beforeRect, afterRect, gridRect] = await Promise.all([
      before.evaluate((element) => element.getBoundingClientRect().toJSON()),
      after.evaluate((element) => element.getBoundingClientRect().toJSON()),
      page
        .getByTestId("diff-preview-grid")
        .evaluate((element) => element.getBoundingClientRect().toJSON()),
    ]);
    expect(beforeRect.right).toBeLessThanOrEqual(afterRect.left + 1);
    expect(Math.abs(beforeRect.top - afterRect.top)).toBeLessThanOrEqual(1);
    expect(rectangleInside(beforeRect, gridRect)).toBe(true);
    expect(rectangleInside(afterRect, gridRect)).toBe(true);

    await page.getByRole("button", { name: "关闭修改前后对比" }).click();
    await expect(page.getByLabel("皮肤 3D 实时预览")).toBeVisible();
  });

  test("可从会话历史回退指定对话的皮肤修改", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("RGBA 十六进制颜色").fill("#AA0000FF");
    await page.getByTestId("skin-editor-canvas").click({
      position: { x: 24, y: 24 },
    });

    await page.locator('summary[aria-label="导出"]').click();
    const projectDownload = page.waitForEvent("download");
    await page
      .locator("details[open]")
      .getByRole("button", { name: /SkinPilot 项目/ })
      .click();
    const projectPath = await (await projectDownload).path();
    expect(projectPath).not.toBeNull();

    const bundle = JSON.parse(
      await readFile(projectPath!, "utf8"),
    ) as MutableProjectBundle;
    const latestEntry = bundle.history.past.at(-1);
    expect(latestEntry).toBeDefined();
    latestEntry!.source = "ai";
    latestEntry!.chatSessionId = bundle.chat.activeSessionId;

    await page.getByLabel("导入 SkinPilot 项目").setInputFiles({
      name: "chat-rollback.skinpilot.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(bundle)),
    });
    await expect(page.getByText(/已导入为新项目/)).toBeVisible();

    const revision = page.getByTestId("texture-revision");
    const revisionBeforeRollback = await revision.textContent();
    await page.getByRole("button", { name: "打开会话历史" }).click();
    const historyDrawer = page.getByRole("complementary", {
      name: "会话历史",
    });
    await expect(historyDrawer).toContainText("1 轮修改");

    const rollbackButton = historyDrawer.getByRole("button", {
      name: /^回退会话修改：/,
    });
    await expect(rollbackButton).toBeEnabled();
    await rollbackButton.click();
    await historyDrawer
      .getByRole("button", { name: /^确认回退会话修改：/ })
      .click();

    await expect(historyDrawer.getByRole("status")).toContainText(
      "已回退「新对话」的 1 轮修改",
    );
    await expect(rollbackButton).toBeDisabled();
    await expect(revision).not.toHaveText(revisionBeforeRollback ?? "");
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
      await expect(page.getByTestId("editor-footer")).toBeVisible();

      const colorMetrics = await page
        .getByLabel("最近使用的颜色")
        .evaluate((element) => ({
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          rect: element.getBoundingClientRect().toJSON(),
        }));
      const brushRect = await page
        .getByRole("group", { name: "笔刷大小" })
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
    await expect(page.getByTestId("part-3d-editor")).toBeVisible({
      timeout: 15_000,
    });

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
          .getByTestId("canvas-badge")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .getByTestId("part-3d-coordinate")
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
        .getByTestId("new-skin-menu")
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

    await page.getByRole("button", { name: "打开会话历史" }).click();
    const historyDrawer = page.getByRole("complementary", {
      name: "会话历史",
    });
    await expect(historyDrawer).toBeVisible();
    await expect(historyDrawer).toContainText("1/50");
    await expect
      .poll(async () => {
        const [historyRect, panelRect] = await Promise.all([
          historyDrawer.evaluate((element) =>
            element.getBoundingClientRect().toJSON(),
          ),
          panel.evaluate((element) => element.getBoundingClientRect().toJSON()),
        ]);
        return rectangleInside(historyRect, panelRect);
      })
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(historyDrawer).toBeHidden();
    await expect(panel).toBeVisible();

    await page.getByRole("button", { name: "打开 AI 连接设置" }).click();
    const dialog = page.getByRole("dialog", { name: "AI 连接设置" });
    await expect(dialog).toContainText("密钥写入本机 localStorage");
    await expect(dialog).toContainText(
      "多角度皮肤联系表会发送给你选择的模型服务",
    );
    await expect(dialog).toContainText("Responses API");
    await expect(dialog).toContainText(
      "必须选择同时支持视觉（图片）输入和函数工具调用的模型",
    );
    await expect(dialog).not.toContainText("Gateway");

    const reasoningSwitch = dialog.getByRole("switch", {
      name: "启用模型思考",
    });
    const reasoningEffort = dialog.getByLabel("思考强度");
    await expect(reasoningSwitch).toBeChecked();
    await expect(reasoningEffort).toHaveValue("provider-default");
    await expect(
      reasoningEffort.getByRole("option", { name: "最低" }),
    ).toHaveCount(0);
    await expect(
      reasoningEffort.getByRole("option", { name: "最高" }),
    ).toHaveCount(1);

    await reasoningEffort.selectOption("max");
    await reasoningSwitch.click();
    await expect(reasoningSwitch).not.toBeChecked();
    await expect(reasoningEffort).toBeDisabled();
    await expect(reasoningEffort).toHaveValue("max");

    await reasoningSwitch.click();
    await expect(reasoningEffort).toBeEnabled();
    await expect(reasoningEffort).toHaveValue("max");
  });
});

test.describe("对话图片附件", () => {
  test("只发送图片后保留在历史与本地项目中", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.evaluate(() => {
      window.localStorage.setItem(
        "skinpilot.ai.connection.v1",
        JSON.stringify({
          kind: "openai-responses",
          apiKey: "e2e-image-key",
          baseURL: "https://models.example/v1",
          modelId: "vision-tools",
          contextWindow: 200_000,
        }),
      );
    });
    await page.reload();
    let modelRequestBody = "";
    await page.route("https://models.example/**", async (route) => {
      modelRequestBody = route.request().postData() ?? "";
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: { message: "This model does not support image input" },
        }),
      });
    });
    await openAiPanel(page, testInfo.project.name);

    const panel = page.getByLabel("AI 像素设计搭档");
    const filename = "very-long-minecraft-skin-color-reference-for-history.png";
    await panel.getByLabel("添加对话图片").setInputFiles({
      name: filename,
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XhN3AAAAAElFTkSuQmCC",
        "base64",
      ),
    });

    await expect(
      panel.getByRole("img", { name: `待发送图片：${filename}` }),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "发送给 AI" }),
    ).toBeEnabled();
    await expect
      .poll(async () =>
        panel.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
      )
      .toBe(true);
    await panel.screenshot({
      path: testInfo.outputPath(`attachment-${testInfo.project.name}.png`),
    });

    await panel.getByRole("button", { name: "发送给 AI" }).click();
    await expect(
      panel.getByRole("img", { name: `对话图片：${filename}` }),
    ).toBeVisible();
    await expect
      .poll(() => modelRequestBody)
      .toContain("data:image/png;base64,");

    await waitForPersistedProject(page, { text: filename });
    await page.reload();
    await openAiPanel(page, testInfo.project.name);
    await expect(
      page
        .getByLabel("AI 像素设计搭档")
        .getByRole("img", { name: `对话图片：${filename}` }),
    ).toBeVisible();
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
    await expectCanvasScreenshotNonBlank(
      page,
      page.getByLabel("三维皮肤预览").locator("canvas"),
    );

    await page.getByRole("tab", { name: "AI" }).click();
    const aiPanel = page.getByLabel("AI 像素设计搭档");
    await expect(aiPanel).toBeVisible();
    await expect(page.getByText("尚未连接模型服务")).toBeVisible();

    await page.getByRole("button", { name: "打开会话历史" }).click();
    const historyDrawer = page.getByRole("complementary", {
      name: "会话历史",
    });
    await expect(historyDrawer).toBeVisible();
    const [historyRect, panelRect, viewportWidths] = await Promise.all([
      historyDrawer.evaluate((element) =>
        element.getBoundingClientRect().toJSON(),
      ),
      aiPanel.evaluate((element) => element.getBoundingClientRect().toJSON()),
      page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      })),
    ]);
    expect(rectangleInside(historyRect, panelRect)).toBe(true);
    expect(viewportWidths.scroll).toBe(viewportWidths.client);
    await historyDrawer.getByRole("button", { name: "新建对话" }).click();
    await expect(historyDrawer).toBeHidden();

    const transitionDuration = await aiPanel.evaluate(
      (element) => getComputedStyle(element).transitionDuration,
    );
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
          .getByLabel("皮肤 3D 实时预览")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
      ]);

      expect(rectanglesOverlap(views, revision)).toBe(false);
      expect(rectanglesOverlap(views, modes)).toBe(false);
      expect(rectangleInside(views, preview)).toBe(true);
      expect(rectangleInside(modes, preview)).toBe(true);
      expect(rectangleInside(revision, preview)).toBe(true);
    }
  });

  test("390px 下 Diff 双预览保持并排且不产生横向滚动", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("RGBA 十六进制颜色").fill("#E36F45FF");
    await page.getByTestId("skin-editor-canvas").click({
      position: { x: 24, y: 24 },
    });
    await page.getByRole("tab", { name: "3D" }).click();
    await page.getByRole("button", { name: "打开修改前后对比" }).click();

    const before = page.getByLabel("改动前 3D 预览");
    const after = page.getByLabel("改动后 3D 预览");
    await expect(before).toBeVisible();
    await expect(after).toBeVisible();

    const [beforeRect, afterRect, panelRect, viewportWidths] =
      await Promise.all([
        before.evaluate((element) => element.getBoundingClientRect().toJSON()),
        after.evaluate((element) => element.getBoundingClientRect().toJSON()),
        page
          .getByLabel("三维皮肤预览")
          .evaluate((element) => element.getBoundingClientRect().toJSON()),
        page.evaluate(() => ({
          client: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
        })),
      ]);

    expect(beforeRect.right).toBeLessThanOrEqual(afterRect.left + 1);
    expect(Math.abs(beforeRect.top - afterRect.top)).toBeLessThanOrEqual(1);
    expect(rectangleInside(beforeRect, panelRect)).toBe(true);
    expect(rectangleInside(afterRect, panelRect)).toBe(true);
    expect(viewportWidths.scroll).toBe(viewportWidths.client);
  });
});

async function openAiPanel(page: Page, projectName: string): Promise<void> {
  if (projectName === "mobile") {
    await page.getByRole("tab", { name: "AI" }).click();
  } else if (projectName === "tablet") {
    await page.getByRole("button", { name: "打开 AI 设计搭档" }).click();
  }
  await expect(page.getByLabel("AI 像素设计搭档")).toBeVisible();
}

type Rect = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

type MutableProjectBundle = {
  history: {
    past: Array<{
      source: "manual" | "ai" | "system";
      chatSessionId?: string;
    }>;
  };
  chat: {
    activeSessionId: string;
  };
};

type PersistedProjectExpectation = {
  skinPngBase64?: string;
  text?: string;
};

async function waitForPersistedProject(
  page: Page,
  expectation: PersistedProjectExpectation,
): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (expected) => {
          const projectId = window.localStorage.getItem(
            "skinpilot.activeProjectId",
          );
          if (!projectId) return false;

          const database = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = window.indexedDB.open("skinpilot");
            request.onsuccess = () => resolve(request.result);
            request.onerror = () =>
              reject(request.error ?? new Error("无法打开项目数据库"));
          });

          try {
            const record = await new Promise<{ json?: unknown } | undefined>(
              (resolve, reject) => {
                const request = database
                  .transaction("projects", "readonly")
                  .objectStore("projects")
                  .get(projectId);
                request.onsuccess = () =>
                  resolve(request.result as { json?: unknown } | undefined);
                request.onerror = () =>
                  reject(request.error ?? new Error("无法读取项目"));
              },
            );
            if (typeof record?.json !== "string") return false;
            if (expected.text && !record.json.includes(expected.text)) {
              return false;
            }
            if (expected.skinPngBase64 !== undefined) {
              const bundle = JSON.parse(record.json) as {
                skin?: { pngBase64?: unknown };
              };
              if (bundle.skin?.pngBase64 !== expected.skinPngBase64) {
                return false;
              }
            }
            return true;
          } finally {
            database.close();
          }
        }, expectation),
      { timeout: 15_000 },
    )
    .toBe(true);
}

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

async function expectCanvasScreenshotNonBlank(
  page: Page,
  canvas: Locator,
): Promise<void> {
  const stats = await canvasColorStats(page, canvas);
  expect(stats.opaquePixels).toBeGreaterThan(0);
  expect(stats.uniqueColors).toBeGreaterThan(8);
}

async function canvasColorStats(
  page: Page,
  canvas: Locator,
): Promise<{
  opaquePixels: number;
  redPixels: number;
  uniqueColors: number;
}> {
  const screenshot = await canvas.screenshot();
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const output = document.createElement("canvas");
    output.width = image.width;
    output.height = image.height;
    const context = output.getContext("2d");
    if (!context) return { opaquePixels: 0, redPixels: 0, uniqueColors: 0 };
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, output.width, output.height).data;
    const colors = new Set<string>();
    let opaquePixels = 0;
    let redPixels = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (pixels[offset + 3] > 0) opaquePixels += 1;
      if (
        pixels[offset] > 140 &&
        pixels[offset] > pixels[offset + 1] * 1.45 &&
        pixels[offset] > pixels[offset + 2] * 1.45
      ) {
        redPixels += 1;
      }
      if (colors.size < 512) {
        colors.add(
          `${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]},${pixels[offset + 3]}`,
        );
      }
    }
    return { opaquePixels, redPixels, uniqueColors: colors.size };
  }, screenshot.toString("base64"));
}
