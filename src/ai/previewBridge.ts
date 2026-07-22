import type {
  PreviewCommand as PreviewServiceCommand,
  PreviewPose as PreviewServicePose,
  PreviewView as PreviewServiceView,
} from "../components/preview/captureService";

export type PreviewView = PreviewServiceView;
export type PreviewPose = PreviewServicePose;

export type PreviewCommand = PreviewServiceCommand;

export type CaptureOptions = {
  views: PreviewView[];
  includeUV: boolean;
};

export type CaptureResult = {
  base64: string;
  mediaType: "image/png";
  width: number;
  height: number;
};
