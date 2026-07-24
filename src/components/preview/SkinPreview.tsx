import {
  Component,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Edges, OrbitControls } from "@react-three/drei";
import {
  Canvas,
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import {
  CanvasTexture,
  FrontSide,
  Group,
  MathUtils,
  MeshStandardMaterial,
  NearestFilter,
  PerspectiveCamera,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";

import type {
  SkinDocument,
  SkinLayer,
  SkinPart,
  SurfaceRef,
} from "../../skin/types";
import {
  createSkinBoxGeometry,
  getSkinPartDimensions,
  getSkinTextureBox,
  MATERIAL_INDEX_TO_FACE,
} from "../../preview/skinGeometry";
import {
  registerPreviewController,
  type CaptureSkinContactSheetOptions,
  type PreviewCommand,
  type PreviewPose,
  type PreviewView,
  type SkinContactSheetCapture,
} from "./captureService";
import styles from "./SkinPreview.module.css";
import { cx } from "../../styles/cx";

const CAMERA_TARGET = new Vector3(0, -0.25, 0);
const DEFAULT_CONTACT_SHEET_VIEWS: readonly PreviewView[] = [
  "front",
  "right",
  "back",
  "left",
];

const CONTROL_VIEWS: readonly PreviewView[] = [
  "front",
  "right",
  "back",
  "left",
  "isometric",
];

const VIEW_LABELS: Readonly<Record<PreviewView, string>> = {
  front: "正",
  right: "右",
  back: "后",
  left: "左",
  top: "顶",
  isometric: "斜",
};

const CONTACT_SHEET_LABELS: Readonly<Record<PreviewView, string>> = {
  front: "FRONT / 正面",
  right: "RIGHT / 右侧",
  back: "BACK / 背面",
  left: "LEFT / 左侧",
  top: "TOP / 顶部",
  isometric: "ISOMETRIC / 斜视",
};

type CaptureRenderer = (
  options?: CaptureSkinContactSheetOptions,
) => Promise<SkinContactSheetCapture>;

export interface SkinPreviewProps {
  document: SkinDocument;
  ariaLabel?: string;
  layers?: Partial<Record<SkinLayer, boolean>>;
  selectedSurface?: SurfaceRef | null;
  view?: PreviewView;
  pose?: PreviewPose;
  autoRotate?: boolean;
  className?: string;
  registerAsPrimary?: boolean;
  showControls?: boolean;
  onSelectSurface?: (surface: SurfaceRef) => void;
  onViewChange?: (view: PreviewView) => void;
  onPoseChange?: (pose: PreviewPose) => void;
  onAutoRotateChange?: (enabled: boolean) => void;
  onTextureFrame?: (revision: number) => void;
}

export function supportsWebGL2(): boolean {
  if (typeof document === "undefined") {
    return true;
  }

  try {
    const canvas = document.createElement("canvas");
    return canvas.getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window === "undefined"
      ? false
      : window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReducedMotion(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return prefersReducedMotion;
}

function cameraPositionForView(view: PreviewView): Vector3 {
  switch (view) {
    case "front":
      return new Vector3(0, -0.1, 7.4);
    case "right":
      return new Vector3(-7.4, -0.1, 0);
    case "back":
      return new Vector3(0, -0.1, -7.4);
    case "left":
      return new Vector3(7.4, -0.1, 0);
    case "top":
      return new Vector3(0, 7.15, 0.01);
    case "isometric":
      return new Vector3(5.25, 2.8, 7.2);
  }
}

function useSkinCanvasTexture(
  documentState: SkinDocument,
  onTextureFrame?: (revision: number) => void,
): CanvasTexture {
  const canvas = useMemo(() => {
    const nextCanvas = document.createElement("canvas");
    nextCanvas.width = documentState.size;
    nextCanvas.height = documentState.size;
    return nextCanvas;
  }, [documentState.size]);

  const texture = useMemo(() => {
    const nextTexture = new CanvasTexture(canvas);
    nextTexture.colorSpace = SRGBColorSpace;
    nextTexture.magFilter = NearestFilter;
    nextTexture.minFilter = NearestFilter;
    nextTexture.generateMipmaps = false;
    nextTexture.name = "SkinPilot shared skin texture";
    return nextTexture;
  }, [canvas]);

  useLayoutEffect(() => {
    const context = canvas.getContext("2d");
    if (
      !context ||
      documentState.pixels.length !==
        documentState.size * documentState.size * 4
    ) {
      return;
    }

    const imageData = context.createImageData(
      documentState.size,
      documentState.size,
    );
    imageData.data.set(documentState.pixels);
    context.putImageData(imageData, 0, 0);
    texture.needsUpdate = true;
    onTextureFrame?.(documentState.revision);
  }, [
    canvas,
    documentState.pixels,
    documentState.revision,
    documentState.size,
    onTextureFrame,
    texture,
  ]);

  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

interface SkinBoxProps {
  part: SkinPart;
  layer: SkinLayer;
  model: SkinDocument["model"];
  size: SkinDocument["size"];
  texture: CanvasTexture;
  selected: boolean;
  onSelectSurface?: (surface: SurfaceRef) => void;
}

function SkinBox({
  part,
  layer,
  model,
  size,
  texture,
  selected,
  onSelectSurface,
}: SkinBoxProps) {
  const geometry = useMemo(() => {
    const dimensions = getSkinPartDimensions(part, model);
    return createSkinBoxGeometry(
      dimensions,
      getSkinTextureBox(part, layer, model, size),
      layer === "outer" ? (part === "head" ? 0.035 : 0.022) : 0,
      size,
    );
  }, [layer, model, part, size]);

  const materials = useMemo(
    () =>
      Array.from({ length: 6 }, () => {
        const material = new MeshStandardMaterial({
          alphaTest: 0.002,
          map: texture,
          metalness: 0,
          roughness: 0.92,
          side: FrontSide,
          transparent: true,
        });
        material.name = `${part}-${layer}`;
        return material;
      }),
    [layer, part, texture],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      materials.forEach((material) => material.dispose());
    },
    [geometry, materials],
  );

  const handleClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      const materialIndex = event.face?.materialIndex ?? 4;
      onSelectSurface?.({
        part,
        layer,
        face: MATERIAL_INDEX_TO_FACE[materialIndex] ?? "front",
      });
    },
    [layer, onSelectSurface, part],
  );

  return (
    <mesh
      castShadow={layer === "inner"}
      receiveShadow
      geometry={geometry}
      material={materials}
      onClick={handleClick}
      onPointerEnter={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.target instanceof HTMLElement) {
          event.nativeEvent.target.style.cursor = "crosshair";
        }
      }}
      onPointerLeave={(event) => {
        if (event.nativeEvent.target instanceof HTMLElement) {
          event.nativeEvent.target.style.cursor = "grab";
        }
      }}
    >
      {selected ? <Edges color="#d95f35" scale={1.012} threshold={15} /> : null}
    </mesh>
  );
}

interface PartLayersProps {
  part: SkinPart;
  model: SkinDocument["model"];
  size: SkinDocument["size"];
  texture: CanvasTexture;
  showInner: boolean;
  showOuter: boolean;
  selectedSurface?: SurfaceRef | null;
  onSelectSurface?: (surface: SurfaceRef) => void;
}

function PartLayers({
  part,
  model,
  size,
  texture,
  showInner,
  showOuter,
  selectedSurface,
  onSelectSurface,
}: PartLayersProps) {
  return (
    <>
      {showInner ? (
        <SkinBox
          layer="inner"
          model={model}
          onSelectSurface={onSelectSurface}
          part={part}
          selected={
            selectedSurface?.part === part && selectedSurface.layer === "inner"
          }
          size={size}
          texture={texture}
        />
      ) : null}
      {showOuter ? (
        <SkinBox
          layer="outer"
          model={model}
          onSelectSurface={onSelectSurface}
          part={part}
          selected={
            selectedSurface?.part === part && selectedSurface.layer === "outer"
          }
          size={size}
          texture={texture}
        />
      ) : null}
    </>
  );
}

interface PlayerModelProps extends Omit<PartLayersProps, "part"> {
  pose: PreviewPose;
  reducedMotion: boolean;
}

function PlayerModel({
  model,
  texture,
  pose,
  reducedMotion,
  ...partProps
}: PlayerModelProps) {
  const head = useRef<Group>(null);
  const rightArm = useRef<Group>(null);
  const leftArm = useRef<Group>(null);
  const rightLeg = useRef<Group>(null);
  const leftLeg = useRef<Group>(null);
  const armWidth = model === "slim" ? 0.375 : 0.5;
  const armX = 0.5 + armWidth / 2;

  useFrame((_, delta) => {
    const rate = reducedMotion ? Number.POSITIVE_INFINITY : 11;
    const walk = pose === "walk";
    const updateRotation = (group: Group | null, target: number) => {
      if (!group) return;
      group.rotation.x = reducedMotion
        ? target
        : MathUtils.damp(group.rotation.x, target, rate, delta);
    };

    updateRotation(rightArm.current, walk ? 0.62 : 0.035);
    updateRotation(leftArm.current, walk ? -0.62 : -0.035);
    updateRotation(rightLeg.current, walk ? -0.52 : 0);
    updateRotation(leftLeg.current, walk ? 0.52 : 0);
    if (head.current) {
      head.current.rotation.z = reducedMotion
        ? walk
          ? -0.035
          : 0
        : MathUtils.damp(
            head.current.rotation.z,
            walk ? -0.035 : 0,
            rate,
            delta,
          );
    }
  });

  return (
    <group>
      <group ref={head} position={[0, 0.75, 0]}>
        <group position={[0, 0.5, 0]}>
          <PartLayers
            {...partProps}
            model={model}
            part="head"
            texture={texture}
          />
        </group>
      </group>

      <PartLayers {...partProps} model={model} part="body" texture={texture} />

      <group ref={rightArm} position={[-armX, 0.75, 0]}>
        <group position={[0, -0.75, 0]}>
          <PartLayers
            {...partProps}
            model={model}
            part="rightArm"
            texture={texture}
          />
        </group>
      </group>
      <group ref={leftArm} position={[armX, 0.75, 0]}>
        <group position={[0, -0.75, 0]}>
          <PartLayers
            {...partProps}
            model={model}
            part="leftArm"
            texture={texture}
          />
        </group>
      </group>

      <group ref={rightLeg} position={[-0.25, -0.75, 0]}>
        <group position={[0, -0.75, 0]}>
          <PartLayers
            {...partProps}
            model={model}
            part="rightLeg"
            texture={texture}
          />
        </group>
      </group>
      <group ref={leftLeg} position={[0.25, -0.75, 0]}>
        <group position={[0, -0.75, 0]}>
          <PartLayers
            {...partProps}
            model={model}
            part="leftLeg"
            texture={texture}
          />
        </group>
      </group>
    </group>
  );
}

interface CameraRigProps {
  view: PreviewView;
  autoRotate: boolean;
  reducedMotion: boolean;
}

function CameraRig({ view, autoRotate, reducedMotion }: CameraRigProps) {
  const camera = useThree((state) => state.camera);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const [transitioning, setTransitioning] = useState(true);
  const destination = useMemo(() => cameraPositionForView(view), [view]);

  useEffect(() => setTransitioning(true), [view]);

  useFrame((_, delta) => {
    if (!transitioning) return;
    const amount = reducedMotion ? 1 : 1 - Math.exp(-8.5 * delta);
    camera.position.lerp(destination, amount);
    controls.current?.target.lerp(CAMERA_TARGET, amount);
    camera.lookAt(controls.current?.target ?? CAMERA_TARGET);
    controls.current?.update();

    if (camera.position.distanceToSquared(destination) < 0.00015) {
      camera.position.copy(destination);
      setTransitioning(false);
    }
  });

  return (
    <OrbitControls
      ref={controls}
      autoRotate={autoRotate && !transitioning}
      autoRotateSpeed={1.15}
      dampingFactor={0.075}
      enableDamping={!reducedMotion}
      enablePan={false}
      maxDistance={11}
      maxPolarAngle={Math.PI * 0.92}
      minDistance={4.7}
      minPolarAngle={Math.PI * 0.08}
      onStart={() => setTransitioning(false)}
      target={CAMERA_TARGET}
    />
  );
}

function clampCaptureSize(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(128, Math.min(512, Math.round(value ?? fallback)));
}

function flipPixelRows(
  source: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray {
  const target = new Uint8ClampedArray(source.length);
  const rowLength = width * 4;

  for (let row = 0; row < height; row += 1) {
    const sourceOffset = (height - row - 1) * rowLength;
    target.set(
      source.subarray(sourceOffset, sourceOffset + rowLength),
      row * rowLength,
    );
  }

  return target;
}

interface CaptureBridgeProps {
  onReady: (capture: CaptureRenderer | null) => void;
}

function CaptureBridge({ onReady }: CaptureBridgeProps) {
  const { camera, gl, scene } = useThree();

  const capture = useCallback<CaptureRenderer>(
    async (options = {}) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );

      if (!(camera instanceof PerspectiveCamera)) {
        throw new Error("当前相机无法生成皮肤联系表。");
      }
      const perspectiveCamera = camera as PerspectiveCamera;

      const requestedViews = options.views?.length
        ? options.views
        : DEFAULT_CONTACT_SHEET_VIEWS;
      const views = requestedViews.filter(
        (item, index) => requestedViews.indexOf(item) === index,
      );
      const tileWidth = clampCaptureSize(options.tileWidth, 256);
      const tileHeight = clampCaptureSize(options.tileHeight, 320);
      const labelHeight = 28;
      const renderHeight = tileHeight - labelHeight;
      const columns = views.length === 1 ? 1 : 2;
      const rows = Math.ceil(views.length / columns);
      const sheet = document.createElement("canvas");
      sheet.width = tileWidth * columns;
      sheet.height = tileHeight * rows;
      const context = sheet.getContext("2d");

      if (!context) {
        throw new Error("浏览器无法创建皮肤联系表画布。");
      }

      context.imageSmoothingEnabled = false;
      context.fillStyle = "#fff7e8";
      context.fillRect(0, 0, sheet.width, sheet.height);

      const previousTarget = gl.getRenderTarget();
      const previousViewport = gl.getViewport(new Vector4()).clone();
      const previousScissor = gl.getScissor(new Vector4()).clone();
      const previousScissorTest = gl.getScissorTest();
      const previousPosition = perspectiveCamera.position.clone();
      const previousQuaternion = perspectiveCamera.quaternion.clone();
      const previousAspect = perspectiveCamera.aspect;
      const renderTarget = new WebGLRenderTarget(tileWidth, renderHeight, {
        depthBuffer: true,
        format: RGBAFormat,
        stencilBuffer: false,
        type: UnsignedByteType,
      });
      renderTarget.texture.colorSpace = SRGBColorSpace;
      const pixels = new Uint8Array(tileWidth * renderHeight * 4);
      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = tileWidth;
      tileCanvas.height = renderHeight;
      const tileContext = tileCanvas.getContext("2d");

      if (!tileContext) {
        renderTarget.dispose();
        throw new Error("浏览器无法读取 3D 预览画面。");
      }

      tileContext.imageSmoothingEnabled = false;

      try {
        gl.setRenderTarget(renderTarget);
        gl.setViewport(0, 0, tileWidth, renderHeight);
        gl.setScissor(0, 0, tileWidth, renderHeight);
        gl.setScissorTest(false);
        perspectiveCamera.aspect = tileWidth / renderHeight;
        perspectiveCamera.updateProjectionMatrix();

        views.forEach((view, index) => {
          perspectiveCamera.position.copy(cameraPositionForView(view));
          perspectiveCamera.lookAt(CAMERA_TARGET);
          perspectiveCamera.updateMatrixWorld(true);
          gl.render(scene, perspectiveCamera);
          gl.readRenderTargetPixels(
            renderTarget,
            0,
            0,
            tileWidth,
            renderHeight,
            pixels,
          );

          const imageData = tileContext.createImageData(
            tileWidth,
            renderHeight,
          );
          imageData.data.set(flipPixelRows(pixels, tileWidth, renderHeight));
          tileContext.putImageData(imageData, 0, 0);

          const x = (index % columns) * tileWidth;
          const y = Math.floor(index / columns) * tileHeight;
          context.fillStyle = "#e8f3da";
          context.fillRect(x, y, tileWidth, labelHeight);
          context.fillStyle = "#263328";
          context.font = "700 13px sans-serif";
          context.textBaseline = "middle";
          context.fillText(
            CONTACT_SHEET_LABELS[view],
            x + 10,
            y + labelHeight / 2,
          );
          context.drawImage(tileCanvas, x, y + labelHeight);
          context.strokeStyle = "#334337";
          context.lineWidth = 2;
          context.strokeRect(x + 1, y + 1, tileWidth - 2, tileHeight - 2);
        });
      } finally {
        perspectiveCamera.position.copy(previousPosition);
        perspectiveCamera.quaternion.copy(previousQuaternion);
        perspectiveCamera.aspect = previousAspect;
        perspectiveCamera.updateProjectionMatrix();
        gl.setRenderTarget(previousTarget);
        gl.setViewport(previousViewport);
        gl.setScissor(previousScissor);
        gl.setScissorTest(previousScissorTest);
        renderTarget.dispose();
      }

      const dataUrl = sheet.toDataURL("image/png");
      return {
        base64: dataUrl.slice(dataUrl.indexOf(",") + 1),
        dataUrl,
        mediaType: "image/png",
        width: sheet.width,
        height: sheet.height,
        views,
      };
    },
    [camera, gl, scene],
  );

  useEffect(() => {
    onReady(capture);
    return () => onReady(null);
  }, [capture, onReady]);

  return null;
}

interface PreviewSceneProps {
  document: SkinDocument;
  layers?: Partial<Record<SkinLayer, boolean>>;
  selectedSurface?: SurfaceRef | null;
  view: PreviewView;
  pose: PreviewPose;
  autoRotate: boolean;
  reducedMotion: boolean;
  onSelectSurface?: (surface: SurfaceRef) => void;
  onTextureFrame?: (revision: number) => void;
  onCaptureReady: (capture: CaptureRenderer | null) => void;
}

function PreviewScene({
  document,
  layers,
  selectedSurface,
  view,
  pose,
  autoRotate,
  reducedMotion,
  onSelectSurface,
  onTextureFrame,
  onCaptureReady,
}: PreviewSceneProps) {
  const texture = useSkinCanvasTexture(document, onTextureFrame);

  return (
    <>
      <color attach="background" args={["#ccecff"]} />
      <ambientLight intensity={1.45} />
      <directionalLight
        castShadow
        intensity={2.2}
        position={[4.5, 7.5, 5.5]}
        shadow-camera-bottom={-5}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-mapSize-height={1024}
        shadow-mapSize-width={1024}
      />
      <directionalLight intensity={0.55} position={[-4, 1.5, -3]} />

      <PlayerModel
        model={document.model}
        onSelectSurface={onSelectSurface}
        pose={pose}
        reducedMotion={reducedMotion}
        selectedSurface={selectedSurface}
        showInner={layers?.inner !== false}
        showOuter={layers?.outer !== false}
        size={document.size}
        texture={texture}
      />
      <gridHelper
        args={[8, 16, "#8ab6b9", "#b8d7d8"]}
        position={[0, -2.25, 0]}
      />
      <CameraRig
        autoRotate={autoRotate}
        reducedMotion={reducedMotion}
        view={view}
      />
      <CaptureBridge onReady={onCaptureReady} />
    </>
  );
}

interface PreviewErrorBoundaryProps {
  children: ReactNode;
}

interface PreviewErrorBoundaryState {
  failed: boolean;
}

class PreviewErrorBoundary extends Component<
  PreviewErrorBoundaryProps,
  PreviewErrorBoundaryState
> {
  state: PreviewErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): PreviewErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("SkinPilot 3D preview failed", error, info);
  }

  render(): ReactNode {
    if (this.state.failed) {
      return <UnsupportedPreview />;
    }

    return this.props.children;
  }
}

function UnsupportedPreview() {
  return (
    <div className={styles.unsupported} role="alert">
      <div>
        <strong>这台设备暂时无法打开 3D 工坊</strong>
        <p>
          SkinPilot 需要
          WebGL2。你仍可编辑与导出皮肤，或改用最新版桌面浏览器查看模型。
        </p>
      </div>
    </div>
  );
}

export function SkinPreview({
  document,
  ariaLabel = "皮肤 3D 实时预览",
  layers,
  selectedSurface,
  view = "isometric",
  pose = "idle",
  autoRotate = false,
  className,
  registerAsPrimary = true,
  showControls = true,
  onSelectSurface,
  onViewChange,
  onPoseChange,
  onAutoRotateChange,
  onTextureFrame,
}: SkinPreviewProps) {
  const [webGL2Available] = useState(supportsWebGL2);
  const [liveView, setLiveView] = useState(view);
  const [livePose, setLivePose] = useState(pose);
  const [liveAutoRotate, setLiveAutoRotate] = useState(autoRotate);
  const [textureRevision, setTextureRevision] = useState(document.revision);
  const captureRef = useRef<CaptureRenderer | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => setLiveView(view), [view]);
  useEffect(() => setLivePose(pose), [pose]);
  useEffect(() => setLiveAutoRotate(autoRotate), [autoRotate]);

  const applyCommand = useCallback(
    (command: PreviewCommand) => {
      if (command.view) {
        setLiveView(command.view);
        onViewChange?.(command.view);
      }
      if (command.pose) {
        setLivePose(command.pose);
        onPoseChange?.(command.pose);
      }
      if (command.autoRotate !== undefined) {
        setLiveAutoRotate(command.autoRotate);
        onAutoRotateChange?.(command.autoRotate);
      }
    },
    [onAutoRotateChange, onPoseChange, onViewChange],
  );

  const captureContactSheet = useCallback<CaptureRenderer>((options) => {
    if (!captureRef.current) {
      return Promise.reject(new Error("3D 场景正在准备，请稍后再试。"));
    }
    return captureRef.current(options);
  }, []);

  const handleCaptureReady = useCallback((capture: CaptureRenderer | null) => {
    captureRef.current = capture;
  }, []);

  const handleTextureFrame = useCallback(
    (revision: number) => {
      setTextureRevision(revision);
      onTextureFrame?.(revision);
    },
    [onTextureFrame],
  );

  useEffect(() => {
    if (!webGL2Available || !registerAsPrimary) {
      return undefined;
    }

    return registerPreviewController({
      captureContactSheet,
      setPreview: applyCommand,
    });
  }, [applyCommand, captureContactSheet, registerAsPrimary, webGL2Available]);

  const classes = cx(styles.skinPreview, className);

  return (
    <section
      aria-label={ariaLabel}
      className={classes}
      data-model={document.model}
      data-revision={document.revision}
    >
      <p className={styles.badge} data-testid="texture-revision">
        {document.model === "slim" ? "ALEX · 3PX" : "STEVE · 4PX"} / REV{" "}
        {String(textureRevision).padStart(3, "0")}
      </p>

      {!webGL2Available ? (
        <UnsupportedPreview />
      ) : (
        <PreviewErrorBoundary>
          <Canvas
            camera={{
              fov: 32,
              near: 0.1,
              far: 100,
              position: [5.25, 2.8, 7.2],
            }}
            className={styles.canvas}
            dpr={[1, 2]}
            gl={{
              alpha: false,
              antialias: false,
              powerPreference: "high-performance",
              preserveDrawingBuffer: true,
            }}
            shadows
          >
            <PreviewScene
              autoRotate={liveAutoRotate && !reducedMotion}
              document={document}
              layers={layers}
              onCaptureReady={handleCaptureReady}
              onSelectSurface={onSelectSurface}
              onTextureFrame={handleTextureFrame}
              pose={livePose}
              reducedMotion={reducedMotion}
              selectedSurface={selectedSurface}
              view={liveView}
            />
          </Canvas>
        </PreviewErrorBoundary>
      )}

      {showControls && webGL2Available ? (
        <div className={styles.controls}>
          <div
            aria-label="预设视角"
            className={styles.viewButtons}
            role="group"
          >
            {CONTROL_VIEWS.map((item) => (
              <button
                aria-label={`${CONTACT_SHEET_LABELS[item]}视角`}
                aria-pressed={liveView === item}
                className={styles.button}
                key={item}
                onClick={() => applyCommand({ view: item })}
                type="button"
              >
                {VIEW_LABELS[item]}
              </button>
            ))}
          </div>

          <div
            aria-label="预览动作"
            className={styles.modeButtons}
            role="group"
          >
            <button
              aria-label="自动旋转"
              aria-pressed={liveAutoRotate && !reducedMotion}
              className={styles.button}
              disabled={reducedMotion}
              onClick={() => applyCommand({ autoRotate: !liveAutoRotate })}
              title={reducedMotion ? "系统已开启减少动态效果" : undefined}
              type="button"
            >
              转
            </button>
            <button
              aria-label={
                livePose === "walk" ? "切换为静止姿态" : "切换为行走姿态"
              }
              aria-pressed={livePose === "walk"}
              className={styles.button}
              onClick={() =>
                applyCommand({ pose: livePose === "walk" ? "idle" : "walk" })
              }
              type="button"
            >
              {livePose === "walk" ? "走" : "站"}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export type SkinPreviewCanvasProps = ComponentProps<typeof Canvas>;
