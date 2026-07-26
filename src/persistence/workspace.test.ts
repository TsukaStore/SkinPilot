import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  createBlankSkin,
  createSkinDocument,
  getPixel,
} from "../skin/document";
import { applySkinOperations } from "../skin/operations";
import {
  captureProjectBundle,
  parseProjectBundleJson,
  serializeProjectBundle,
} from "../project/projectBundle";
import {
  resetChatSessionStoreForTests,
  useChatSessionStore,
} from "../store/chat-session-store";
import { useProjectLibraryStore } from "../store/project-library-store";
import {
  bindWorkspaceAutosave,
  resetSkinStoreForTests,
  useSkinStore,
} from "../store/skin-store";
import {
  createProject,
  deleteProject,
  getActiveProjectId,
  getProject,
  hydrateProjectsFromStorage,
  importFileAsNewProject,
  listProjects,
  persistActiveProject,
  renameProject,
  switchProject,
} from "./projects";
import { persistCurrentWorkspace } from "./workspace";

describe("multi-project persistence", () => {
  beforeEach(async () => {
    resetSkinStoreForTests(createBlankSkin("classic"));
    resetChatSessionStoreForTests();
    useProjectLibraryStore.setState({
      ready: false,
      projects: [],
      activeProjectId: null,
      busy: false,
      error: null,
    });
    window.localStorage.clear();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase("skinpilot");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => resolve();
    });
  });

  it("creates, switches, and restores separate project workspaces", async () => {
    const first = await createProject({
      name: "项目 A",
      seed: "defaultClassic",
    });
    const painted = applySkinOperations(useSkinStore.getState().document, [
      { type: "pixel", x: 2, y: 3, color: "#112233FF" },
    ]).document;
    useSkinStore.setState({ document: painted });
    const chatState = useChatSessionStore.getState();
    const firstChatId = chatState.activeSessionId;
    chatState.publishFromUi(firstChatId, chatState.workspaceGeneration, [
      {
        id: "a-chat",
        role: "user",
        parts: [{ type: "text", text: "A 的对话", state: "done" }],
      },
    ]);
    const secondChatId = useChatSessionStore.getState().createSession();
    useChatSessionStore
      .getState()
      .publishFromUi(secondChatId, chatState.workspaceGeneration, [
        {
          id: "a-chat-2",
          role: "user",
          parts: [{ type: "text", text: "A 的第二段对话", state: "done" }],
        },
      ]);
    useChatSessionStore.getState().switchSession(firstChatId);
    await persistActiveProject(first.id, "项目 A");

    const second = await createProject({
      name: "项目 B",
      seed: "blank",
      model: "slim",
    });
    expect(useSkinStore.getState().document.model).toBe("slim");
    expect(getPixel(useSkinStore.getState().document, 2, 3)).toBe("#00000000");
    expect(useChatSessionStore.getState().messages).toHaveLength(0);

    await switchProject(first.id, second.id);
    expect(getActiveProjectId()).toBe(first.id);
    expect(getPixel(useSkinStore.getState().document, 2, 3)).toBe("#112233FF");
    expect(useChatSessionStore.getState().messages[0]).toMatchObject({
      id: "a-chat",
    });
    expect(useChatSessionStore.getState().sessions).toHaveLength(2);

    const listed = await listProjects();
    expect(listed.map((project) => project.name).sort()).toEqual([
      "项目 A",
      "项目 B",
    ]);
  });

  it("hydrates active project on boot", async () => {
    const created = await createProject({
      name: "开机恢复",
      seed: "defaultSlim",
    });
    await persistActiveProject(created.id, "开机恢复");

    resetSkinStoreForTests(createBlankSkin("classic"));
    useChatSessionStore.getState().clear();

    const result = await hydrateProjectsFromStorage();
    expect(result.active.id).toBe(created.id);
    expect(useSkinStore.getState().document.model).toBe("slim");
  });

  it("does not reactivate the old project when autosave overlaps a switch", async () => {
    const first = await createProject({ name: "项目 A", seed: "blank" });
    const second = await createProject({ name: "项目 B", seed: "defaultSlim" });
    await switchProject(first.id, second.id);

    const autosave = persistCurrentWorkspace();
    const switching = switchProject(second.id, first.id);
    await Promise.all([autosave, switching]);

    expect(getActiveProjectId()).toBe(second.id);
    expect(useSkinStore.getState().document.model).toBe("slim");
  });

  it("autosaves a replacement document with the same revision and model", async () => {
    const created = await createProject({ name: "同修订替换", seed: "blank" });
    const blank = createBlankSkin("classic");
    const pixels = new Uint8ClampedArray(blank.pixels);
    pixels.set([0x11, 0x22, 0x33, 0xff], (3 * blank.size + 2) * 4);
    const replacement = createSkinDocument(pixels, "classic", 0);
    const stopAutosave = bindWorkspaceAutosave(5);
    let stopStatusListener = () => {};

    try {
      const saved = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("自动保存未完成")),
          3_000,
        );
        stopStatusListener = useSkinStore.subscribe((state, previous) => {
          if (
            previous.draftStatus === "saving" &&
            state.draftStatus === "saved"
          ) {
            clearTimeout(timeout);
            stopStatusListener();
            resolve();
          }
        });
      });

      useSkinStore.getState().loadDocument(replacement);
      await saved;

      const record = await getProject(created.id);
      expect(record).not.toBeNull();
      const snapshot = await parseProjectBundleJson(record!.json);
      expect(getPixel(snapshot.document, 2, 3)).toBe("#112233FF");
    } finally {
      stopStatusListener();
      stopAutosave();
    }
  });

  it("activates a new project id before replacing the live workspace", async () => {
    await createProject({ name: "旧项目", seed: "blank" });
    let activeIdDuringReplacement: string | null = null;
    const unsubscribe = useChatSessionStore.subscribe((state, previous) => {
      if (state.workspaceGeneration !== previous.workspaceGeneration) {
        activeIdDuringReplacement = getActiveProjectId();
      }
    });

    const created = await createProject({
      name: "新项目",
      seed: "defaultSlim",
    });
    unsubscribe();

    expect(activeIdDuringReplacement).toBe(created.id);
  });

  it("activates an imported project id before applying its workspace", async () => {
    await createProject({ name: "旧项目", seed: "blank" });
    const bundle = await captureProjectBundle();
    const file = new File([serializeProjectBundle(bundle)], "import.json", {
      type: "application/json",
    });
    let activeIdDuringReplacement: string | null = null;
    const unsubscribe = useChatSessionStore.subscribe((state, previous) => {
      if (state.workspaceGeneration !== previous.workspaceGeneration) {
        activeIdDuringReplacement = getActiveProjectId();
      }
    });

    const imported = await importFileAsNewProject(file, "导入项目");
    unsubscribe();

    expect(activeIdDuringReplacement).toBe(imported.id);
  });

  it("restores the previous live workspace when creating a project fails", async () => {
    const first = await createProject({
      name: "原项目",
      seed: "defaultClassic",
    });
    const chatState = useChatSessionStore.getState();
    chatState.publishFromUi(
      chatState.activeSessionId,
      chatState.workspaceGeneration,
      [
        {
          id: "original-chat",
          role: "user",
          parts: [{ type: "text", text: "原项目对话", state: "done" }],
        },
      ],
    );
    await persistActiveProject(first.id);
    const put = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(() => {
        throw new Error("forced put failure");
      });

    try {
      await expect(
        createProject({ name: "失败项目", seed: "defaultSlim" }),
      ).rejects.toThrow(/无法保存项目/);
    } finally {
      put.mockRestore();
    }

    expect(getActiveProjectId()).toBe(first.id);
    expect(useSkinStore.getState().document.model).toBe("classic");
    expect(useChatSessionStore.getState().messages[0]?.id).toBe(
      "original-chat",
    );
  });

  it("serializes saves with rename and delete mutations", async () => {
    const first = await createProject({ name: "待修改", seed: "blank" });
    const savingBeforeRename = persistActiveProject(first.id);
    const renaming = renameProject(first.id, "新名称");
    await Promise.all([savingBeforeRename, renaming]);
    expect(
      (await listProjects()).find((project) => project.id === first.id)?.name,
    ).toBe("新名称");

    await createProject({ name: "保留项目", seed: "defaultSlim" });
    const savingBeforeDelete = persistActiveProject(first.id);
    const deleting = deleteProject(first.id);
    await Promise.all([savingBeforeDelete, deleting]);
    expect(
      (await listProjects()).some((project) => project.id === first.id),
    ).toBe(false);
  });
});
