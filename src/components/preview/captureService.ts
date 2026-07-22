export type PreviewView =
  | "front"
  | "right"
  | "back"
  | "left"
  | "top"
  | "isometric";
export type PreviewPose = "idle" | "walk";

export interface PreviewCommand {
  view?: PreviewView;
  pose?: PreviewPose;
  autoRotate?: boolean;
}

export interface CaptureSkinContactSheetOptions {
  views?: readonly PreviewView[];
  tileWidth?: number;
  tileHeight?: number;
  /** The AI layer may append a UV tile after the 3D sheet is captured. */
  includeUV?: boolean;
}

export interface SkinContactSheetCapture {
  base64: string;
  dataUrl: string;
  mediaType: "image/png";
  width: number;
  height: number;
  views: readonly PreviewView[];
}

export interface PreviewController {
  captureContactSheet(
    options?: CaptureSkinContactSheetOptions,
  ): Promise<SkinContactSheetCapture>;
  setPreview(command: PreviewCommand): void;
}

let activeController: PreviewController | null = null;

export function registerPreviewController(
  controller: PreviewController,
): () => void {
  activeController = controller;

  return () => {
    if (activeController === controller) {
      activeController = null;
    }
  };
}

export function hasActiveSkinPreview(): boolean {
  return activeController !== null;
}

export function setPreviewCommand(command: PreviewCommand): boolean {
  if (!activeController) {
    return false;
  }

  activeController.setPreview(command);
  return true;
}

export async function captureSkinContactSheet(
  options: CaptureSkinContactSheetOptions = {},
): Promise<SkinContactSheetCapture> {
  if (!activeController) {
    throw new Error("3D 预览尚未就绪，无法检查皮肤。");
  }

  return activeController.captureContactSheet(options);
}

export function __resetPreviewControllerForTests(): void {
  activeController = null;
}
