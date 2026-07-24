import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { Edges, OrbitControls } from "@react-three/drei";
import {
  Canvas,
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  MOUSE,
  MeshStandardMaterial,
  NearestFilter,
  SRGBColorSpace,
  TOUCH,
  Vector3,
} from "three";
import {
  createSkinBoxGeometry,
  getSkinPartDimensions,
  getSkinTextureBox,
  type SkinPartDimensions,
} from "../../preview/skinGeometry";
import type {
  RgbaHex,
  SkinDocument,
  SkinFace,
  SkinLayer,
  SurfacePoint,
  SurfaceRef,
} from "../../skin/types";
import { SKIN_FACES } from "../../skin/types";
import { getSurfaceSize, surfaceToUv } from "../../skin/uv";
import { useSkinStore } from "../../store/skinStore";
import type { EditorTool } from "../../store/skin-store";
import { cx } from "../../styles/cx";
import ui from "../../styles/ui.module.css";
import {
  part3dHitToSurfacePoint,
  sameSurface,
  surfaceLine,
  surfacePointsToPixelOperations,
  surfaceRectangle,
} from "./part3d";
import styles from "./EditorPanel.module.css";

const CAMERA_TARGET = new Vector3(0, 0, 0);

type PartView = "front" | "right" | "back" | "left" | "top" | "isometric";

const PART_VIEW_OPTIONS: ReadonlyArray<{
  value: PartView;
  label: string;
  shortLabel: string;
  face?: SkinFace;
}> = [
  { value: "front", label: "正面视角", shortLabel: "正", face: "front" },
  { value: "right", label: "右侧视角", shortLabel: "右", face: "right" },
  { value: "back", label: "背面视角", shortLabel: "后", face: "back" },
  { value: "left", label: "左侧视角", shortLabel: "左", face: "left" },
  { value: "top", label: "顶部视角", shortLabel: "顶", face: "top" },
  { value: "isometric", label: "斜视视角", shortLabel: "斜" },
];

const FACE_LABELS: Readonly<Record<SkinFace, string>> = {
  front: "正面",
  right: "右侧",
  back: "背面",
  left: "左侧",
  top: "顶部",
  bottom: "底部",
};

interface Part3DEditorProps {
  orbitMode: boolean;
  onOrbitModeChange: (enabled: boolean) => void;
}

interface ActiveStroke {
  color: RgbaHex;
  last: SurfacePoint;
  lastOnStartFace: SurfacePoint;
  start: SurfacePoint;
  tool: EditorTool;
}

export default function Part3DEditor({
  orbitMode,
  onOrbitModeChange,
}: Part3DEditorProps) {
  const documentState = useSkinStore((state) => state.document);
  const selectedSurface = useSkinStore((state) => state.selectedSurface);
  const activeLayer = useSkinStore((state) => state.activeLayer);
  const showInner = useSkinStore((state) => state.showInner);
  const showOuter = useSkinStore((state) => state.showOuter);
  const isAiRunning = useSkinStore((state) => state.isAiRunning);
  const [webGL2Available] = useState(supportsWebGL2);
  const [view, setView] = useState<PartView>("isometric");
  const [hoveredPoint, setHoveredPoint] = useState<SurfacePoint | null>(null);
  const strokeRef = useRef<ActiveStroke | null>(null);
  const identityRef = useRef("");
  const activeLayerVisible = activeLayer === "inner" ? showInner : showOuter;

  const finishStroke = useCallback(
    (cancelShape = false, filledRectangle = false) => {
      const stroke = strokeRef.current;
      if (!stroke) return;
      strokeRef.current = null;

      if (!cancelShape && stroke.tool === "line") {
        applySurfacePoints(
          surfaceLine(stroke.start, stroke.lastOnStartFace),
          stroke.color,
        );
      }
      if (!cancelShape && stroke.tool === "rectangle") {
        applySurfacePoints(
          surfaceRectangle(
            stroke.start,
            stroke.lastOnStartFace,
            filledRectangle,
          ),
          stroke.color,
        );
      }
      useSkinStore.getState().commitStroke();
    },
    [],
  );

  useEffect(() => {
    const finishFromWindow = (event: PointerEvent) =>
      finishStroke(false, event.altKey);
    const cancelFromWindow = () => finishStroke(true);
    window.addEventListener("pointerup", finishFromWindow);
    window.addEventListener("pointercancel", cancelFromWindow);
    window.addEventListener("blur", cancelFromWindow);
    return () => {
      window.removeEventListener("pointerup", finishFromWindow);
      window.removeEventListener("pointercancel", cancelFromWindow);
      window.removeEventListener("blur", cancelFromWindow);
      finishStroke(true);
    };
  }, [finishStroke]);

  useEffect(() => {
    const identity = `${selectedSurface.part}:${activeLayer}:${documentState.model}`;
    if (identityRef.current && identityRef.current !== identity) {
      finishStroke(true);
      setHoveredPoint(null);
      setView("isometric");
    }
    identityRef.current = identity;
  }, [activeLayer, documentState.model, finishStroke, selectedSurface.part]);

  useEffect(() => {
    if (isAiRunning) finishStroke(true);
  }, [finishStroke, isAiRunning]);

  const pointFromEvent = useCallback(
    (event: ThreeEvent<PointerEvent>) =>
      part3dHitToSurfacePoint(
        selectedSurface.part,
        activeLayer,
        documentState.model,
        event.face?.materialIndex,
        event.uv,
        documentState.size,
      ),
    [
      activeLayer,
      documentState.model,
      documentState.size,
      selectedSurface.part,
    ],
  );

  const handlePointerDown = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (
        orbitMode ||
        isAiRunning ||
        !activeLayerVisible ||
        event.button !== 0
      ) {
        return;
      }
      const point = pointFromEvent(event);
      if (!point) return;
      event.stopPropagation();
      setHoveredPoint(point);

      const state = useSkinStore.getState();
      if (!sameSurfacePointRef(state.selectedSurface, point.surface)) {
        state.setSelectedSurface(point.surface);
      }
      if (state.tool === "eyedropper") {
        const uv = surfaceToUv(
          point.surface,
          point.x,
          point.y,
          state.document.model,
          state.document.size,
        );
        state.setColor(
          colorAt(state.document.pixels, uv.x, uv.y, state.document.size),
        );
        return;
      }
      if (state.tool === "fill") {
        fillSurface(point);
        return;
      }

      state.beginStroke();
      strokeRef.current = {
        color: state.color,
        last: point,
        lastOnStartFace: point,
        start: point,
        tool: state.tool,
      };
      if (state.tool === "pencil" || state.tool === "eraser") {
        applySurfacePoints(
          [point],
          state.tool === "eraser" ? "#00000000" : state.color,
        );
      }
    },
    [activeLayerVisible, isAiRunning, orbitMode, pointFromEvent],
  );

  const handlePointerMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (orbitMode) {
        setHoveredPoint(null);
        return;
      }
      const point = pointFromEvent(event);
      if (!point) return;
      setHoveredPoint(point);
      const stroke = strokeRef.current;
      if (!stroke || (stroke.tool !== "pencil" && stroke.tool !== "eraser")) {
        if (stroke && sameSurface(stroke.start, point)) {
          stroke.lastOnStartFace = point;
          stroke.last = point;
        }
        return;
      }

      if (
        stroke.last.x === point.x &&
        stroke.last.y === point.y &&
        sameSurface(stroke.last, point)
      ) {
        return;
      }
      applySurfacePoints(
        surfaceLine(stroke.last, point),
        stroke.tool === "eraser" ? "#00000000" : stroke.color,
      );
      stroke.last = point;
      if (sameSurface(stroke.start, point)) stroke.lastOnStartFace = point;
    },
    [orbitMode, pointFromEvent],
  );

  const selectView = (nextView: PartView) => {
    setView(nextView);
    const face = PART_VIEW_OPTIONS.find(
      (item) => item.value === nextView,
    )?.face;
    if (face) {
      useSkinStore.getState().setSelectedSurface({
        part: selectedSurface.part,
        layer: activeLayer,
        face,
      });
    }
  };

  if (!webGL2Available) {
    return (
      <div className={styles.part3DFallback} role="status">
        <strong>这台设备无法打开部位 3D 绘制</strong>
        <span>可以继续使用六面展开模式精确编辑像素。</span>
        <button
          className={ui.button}
          onClick={() => useSkinStore.getState().setEditorMode("part")}
          type="button"
        >
          切换到部位展开
        </button>
      </div>
    );
  }

  const currentUv = hoveredPoint
    ? surfaceToUv(
        hoveredPoint.surface,
        hoveredPoint.x,
        hoveredPoint.y,
        documentState.model,
        documentState.size,
      )
    : null;

  return (
    <div
      aria-label={`${partLabel(selectedSurface.part)} 3D 像素绘制区`}
      className={styles.part3DEditor}
      data-orbit-mode={orbitMode ? "true" : "false"}
      data-testid="part-3d-editor"
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "o") onOrbitModeChange(true);
        if (event.key.toLowerCase() === "p" || event.key === "Escape")
          onOrbitModeChange(false);
      }}
      tabIndex={0}
    >
      <Canvas
        camera={{
          far: 100,
          fov: 34,
          near: 0.1,
          position: [2.8, 1.8, 3.4],
        }}
        className={styles.part3DCanvas}
        dpr={[1, 2]}
        gl={{ antialias: false, powerPreference: "high-performance" }}
      >
        <PartEditorScene
          activeLayer={activeLayer}
          activeLayerVisible={activeLayerVisible}
          documentState={documentState}
          hoveredPoint={hoveredPoint}
          onPointerDown={handlePointerDown}
          onPointerLeave={() => {
            if (!strokeRef.current) setHoveredPoint(null);
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => finishStroke(false, event.altKey)}
          orbitMode={orbitMode}
          part={selectedSurface.part}
          showInner={showInner}
          showOuter={showOuter}
          view={view}
        />
      </Canvas>

      <div aria-label="3D 交互方式" className={styles.part3DMode} role="group">
        <button
          aria-pressed={!orbitMode}
          onClick={() => onOrbitModeChange(false)}
          type="button"
        >
          绘制
        </button>
        <button
          aria-pressed={orbitMode}
          onClick={() => onOrbitModeChange(true)}
          type="button"
        >
          观察
        </button>
      </div>

      <div
        aria-label="部位 3D 视角"
        className={styles.part3DViews}
        role="group"
      >
        {PART_VIEW_OPTIONS.map((item) => (
          <button
            aria-label={item.label}
            aria-pressed={view === item.value}
            key={item.value}
            onClick={() => selectView(item.value)}
            type="button"
          >
            {item.shortLabel}
          </button>
        ))}
      </div>

      <span className={styles.part3DHint}>
        {orbitMode ? "拖动旋转 · 滚轮或双指缩放" : "左键或单指绘制 · 右键旋转"}
      </span>
      <span
        className={cx(styles.coordinateReadout, styles.part3DCoordinate)}
        data-testid="part-3d-coordinate"
      >
        {currentUv
          ? `${FACE_LABELS[hoveredPoint!.surface.face]} · UV ${String(currentUv.x).padStart(2, "0")}:${String(currentUv.y).padStart(2, "0")}`
          : orbitMode
            ? "观察模式"
            : "悬停模型定位像素"}
      </span>
      {!activeLayerVisible ? (
        <div className={styles.part3DLayerWarning} role="status">
          当前编辑层已隐藏，显示后才能落笔
        </div>
      ) : null}
    </div>
  );
}

interface PartEditorSceneProps {
  activeLayer: SkinLayer;
  activeLayerVisible: boolean;
  documentState: SkinDocument;
  hoveredPoint: SurfacePoint | null;
  onPointerDown: (event: ThreeEvent<PointerEvent>) => void;
  onPointerLeave: () => void;
  onPointerMove: (event: ThreeEvent<PointerEvent>) => void;
  onPointerUp: (event: ThreeEvent<PointerEvent>) => void;
  orbitMode: boolean;
  part: SurfaceRef["part"];
  showInner: boolean;
  showOuter: boolean;
  view: PartView;
}

function PartEditorScene({
  activeLayer,
  activeLayerVisible,
  documentState,
  hoveredPoint,
  onPointerDown,
  onPointerLeave,
  onPointerMove,
  onPointerUp,
  orbitMode,
  part,
  showInner,
  showOuter,
  view,
}: PartEditorSceneProps) {
  const texture = useSkinTexture(documentState);
  const otherLayer: SkinLayer = activeLayer === "inner" ? "outer" : "inner";
  const otherLayerVisible = otherLayer === "inner" ? showInner : showOuter;
  const dimensions = getSkinPartDimensions(part, documentState.model);

  return (
    <>
      <color args={["#dff3fb"]} attach="background" />
      <ambientLight intensity={1.8} />
      <directionalLight intensity={2.5} position={[3, 5, 4]} />
      <directionalLight intensity={0.65} position={[-3, 1, -2]} />

      {otherLayerVisible ? (
        <PartLayerMesh
          documentState={documentState}
          layer={otherLayer}
          passive
          part={part}
          texture={texture}
        />
      ) : null}
      <PartLayerMesh
        documentState={documentState}
        hidden={!activeLayerVisible}
        layer={activeLayer}
        onPointerDown={onPointerDown}
        onPointerLeave={onPointerLeave}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        part={part}
        texture={texture}
      />
      <PartPixelGrid
        layer={activeLayer}
        model={documentState.model}
        part={part}
        size={documentState.size}
      />
      {hoveredPoint && activeLayerVisible && !orbitMode ? (
        <PixelMarker
          dimensions={dimensions}
          point={hoveredPoint}
          size={documentState.size}
        />
      ) : null}
      <PartCameraRig
        dimensions={dimensions}
        orbitMode={orbitMode}
        view={view}
      />
    </>
  );
}

interface PartLayerMeshProps {
  documentState: SkinDocument;
  hidden?: boolean;
  layer: SkinLayer;
  onPointerDown?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerLeave?: () => void;
  onPointerMove?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerUp?: (event: ThreeEvent<PointerEvent>) => void;
  part: SurfaceRef["part"];
  passive?: boolean;
  texture: CanvasTexture;
}

function PartLayerMesh({
  documentState,
  hidden = false,
  layer,
  onPointerDown,
  onPointerLeave,
  onPointerMove,
  onPointerUp,
  part,
  passive = false,
  texture,
}: PartLayerMeshProps) {
  const inflate = layerInflate(part, layer);
  const geometry = useMemo(() => {
    const dimensions = getSkinPartDimensions(part, documentState.model);
    return createSkinBoxGeometry(
      dimensions,
      getSkinTextureBox(part, layer, documentState.model, documentState.size),
      inflate,
      documentState.size,
    );
  }, [documentState.model, documentState.size, inflate, layer, part]);
  const materials = useMemo(
    () =>
      Array.from({ length: 6 }, (_, materialIndex) => {
        const material = new MeshStandardMaterial({
          alphaTest: hidden ? 0 : 0.002,
          color: hidden ? "#b7d9df" : "#ffffff",
          depthWrite: !hidden,
          map: hidden ? null : texture,
          metalness: 0,
          opacity: hidden ? 0.18 : 1,
          roughness: 0.92,
          transparent: true,
        });
        material.name = `${part}-${layer}-${materialIndex}`;
        return material;
      }),
    [hidden, layer, part, texture],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      materials.forEach((material) => material.dispose());
    },
    [geometry, materials],
  );

  return (
    <mesh
      geometry={geometry}
      material={materials}
      onPointerDown={onPointerDown}
      onPointerLeave={onPointerLeave}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      raycast={passive ? () => undefined : undefined}
      renderOrder={layer === "inner" ? 1 : 2}
    >
      <Edges
        color={passive ? "#71949a" : "#d95f35"}
        scale={1.006}
        threshold={15}
      />
    </mesh>
  );
}

function PartPixelGrid({
  layer,
  model,
  part,
  size,
}: {
  layer: SkinLayer;
  model: SkinDocument["model"];
  part: SurfaceRef["part"];
  size: SkinDocument["size"];
}) {
  const geometry = useMemo(
    () => createPixelGridGeometry(part, layer, model, size),
    [layer, model, part, size],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry} raycast={() => undefined} renderOrder={4}>
      <lineBasicMaterial
        color="#334337"
        depthWrite={false}
        opacity={0.28}
        transparent
      />
    </lineSegments>
  );
}

function PixelMarker({
  dimensions,
  point,
  size,
}: {
  dimensions: SkinPartDimensions;
  point: SurfacePoint;
  size: SkinDocument["size"];
}) {
  const marker = pixelMarkerTransform(
    point,
    dimensions,
    layerInflate(point.surface.part, point.surface.layer),
    size,
  );
  return (
    <mesh
      position={marker.position}
      raycast={() => undefined}
      renderOrder={6}
      rotation={marker.rotation}
    >
      <planeGeometry args={[marker.width * 0.9, marker.height * 0.9]} />
      <meshBasicMaterial
        color="#f07a4f"
        depthTest={false}
        opacity={0.5}
        side={DoubleSide}
        transparent
      />
      <Edges color="#8f301f" />
    </mesh>
  );
}

function PartCameraRig({
  dimensions,
  orbitMode,
  view,
}: {
  dimensions: SkinPartDimensions;
  orbitMode: boolean;
  view: PartView;
}) {
  const camera = useThree((state) => state.camera);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const [transitioning, setTransitioning] = useState(true);
  const distance =
    Math.max(dimensions.width, dimensions.height, dimensions.depth) * 3.2;
  const destination = useMemo(
    () => partCameraPosition(view, distance),
    [distance, view],
  );

  useEffect(() => setTransitioning(true), [destination]);
  useFrame((_, delta) => {
    if (!transitioning) return;
    const amount = 1 - Math.exp(-9 * delta);
    camera.position.lerp(destination, amount);
    controls.current?.target.lerp(CAMERA_TARGET, amount);
    camera.lookAt(controls.current?.target ?? CAMERA_TARGET);
    controls.current?.update();
    if (camera.position.distanceToSquared(destination) < 0.0001) {
      camera.position.copy(destination);
      setTransitioning(false);
    }
  });

  return (
    <OrbitControls
      ref={controls}
      dampingFactor={0.08}
      enableDamping
      enablePan={false}
      maxDistance={distance * 1.7}
      minDistance={distance * 0.55}
      mouseButtons={{
        LEFT: orbitMode ? MOUSE.ROTATE : undefined,
        MIDDLE: MOUSE.DOLLY,
        RIGHT: MOUSE.ROTATE,
      }}
      onStart={() => setTransitioning(false)}
      target={CAMERA_TARGET}
      touches={{
        ONE: orbitMode ? TOUCH.ROTATE : undefined,
        TWO: TOUCH.DOLLY_ROTATE,
      }}
    />
  );
}

function useSkinTexture(documentState: SkinDocument): CanvasTexture {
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
    nextTexture.name = "SkinPilot part editor texture";
    return nextTexture;
  }, [canvas]);

  useLayoutEffect(() => {
    const context = canvas.getContext("2d");
    if (
      !context ||
      documentState.pixels.length !==
        documentState.size * documentState.size * 4
    )
      return;
    const imageData = context.createImageData(
      documentState.size,
      documentState.size,
    );
    imageData.data.set(documentState.pixels);
    context.putImageData(imageData, 0, 0);
    texture.needsUpdate = true;
  }, [
    canvas,
    documentState.pixels,
    documentState.revision,
    documentState.size,
    texture,
  ]);

  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function fillSurface(start: SurfacePoint): void {
  const state = useSkinStore.getState();
  const size = getSurfaceSize(
    start.surface,
    state.document.model,
    state.document.size,
  );
  const startUv = surfaceToUv(
    start.surface,
    start.x,
    start.y,
    state.document.model,
    state.document.size,
  );
  const target = colorAt(
    state.document.pixels,
    startUv.x,
    startUv.y,
    state.document.size,
  );
  const queue: SurfacePoint[] = [start];
  const connected: SurfacePoint[] = [];
  const visited = new Set<string>();

  for (let index = 0; index < queue.length; index += 1) {
    const point = queue[index];
    const key = `${point.x}:${point.y}`;
    if (
      visited.has(key) ||
      point.x < 0 ||
      point.y < 0 ||
      point.x >= size.width ||
      point.y >= size.height
    ) {
      continue;
    }
    visited.add(key);
    const uv = surfaceToUv(
      point.surface,
      point.x,
      point.y,
      state.document.model,
      state.document.size,
    );
    if (
      colorAt(state.document.pixels, uv.x, uv.y, state.document.size) !== target
    )
      continue;
    connected.push(point);
    queue.push(
      { ...point, x: point.x - 1 },
      { ...point, x: point.x + 1 },
      { ...point, y: point.y - 1 },
      { ...point, y: point.y + 1 },
    );
  }

  state.beginStroke();
  applySurfacePoints(connected, state.color);
  state.commitStroke();
}

function applySurfacePoints(points: readonly SurfacePoint[], color: RgbaHex) {
  if (points.length === 0) return;
  const state = useSkinStore.getState();
  const operations = surfacePointsToPixelOperations(
    points,
    state.document.model,
    state.brushSize,
    state.mirror,
    color,
    state.document.size,
  );
  if (operations.length > 0) state.applyOperations(operations, "manual");
}

function colorAt(
  pixels: Uint8ClampedArray,
  x: number,
  y: number,
  size: SkinDocument["size"],
): RgbaHex {
  const offset = (y * size + x) * 4;
  return `#${[
    pixels[offset],
    pixels[offset + 1],
    pixels[offset + 2],
    pixels[offset + 3],
  ]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase() as RgbaHex;
}

function sameSurfacePointRef(left: SurfaceRef, right: SurfaceRef): boolean {
  return (
    left.part === right.part &&
    left.layer === right.layer &&
    left.face === right.face
  );
}

function supportsWebGL2(): boolean {
  if (
    typeof document === "undefined" ||
    typeof WebGL2RenderingContext === "undefined"
  ) {
    return false;
  }
  try {
    return (
      document.createElement("canvas").getContext("webgl2") instanceof
      WebGL2RenderingContext
    );
  } catch {
    return false;
  }
}

function layerInflate(part: SurfaceRef["part"], layer: SkinLayer): number {
  return layer === "outer" ? (part === "head" ? 0.035 : 0.022) : 0;
}

function partCameraPosition(view: PartView, distance: number): Vector3 {
  switch (view) {
    case "front":
      return new Vector3(0, 0, distance);
    case "right":
      return new Vector3(-distance, 0, 0);
    case "back":
      return new Vector3(0, 0, -distance);
    case "left":
      return new Vector3(distance, 0, 0);
    case "top":
      return new Vector3(0, distance, 0.01);
    case "isometric":
      return new Vector3(distance * 0.78, distance * 0.5, distance);
  }
}

function createPixelGridGeometry(
  part: SurfaceRef["part"],
  layer: SkinLayer,
  model: SkinDocument["model"],
  skinSize: SkinDocument["size"],
): BufferGeometry {
  const dimensions = getSkinPartDimensions(part, model);
  const inflate = layerInflate(part, layer);
  const positions: number[] = [];

  for (const face of SKIN_FACES) {
    const surface = { part, layer, face } satisfies SurfaceRef;
    const size = getSurfaceSize(surface, model, skinSize);
    for (let x = 1; x < size.width; x += 1) {
      positions.push(
        ...surfaceBoundaryPosition(face, x, 0, size, dimensions, inflate),
        ...surfaceBoundaryPosition(
          face,
          x,
          size.height,
          size,
          dimensions,
          inflate,
        ),
      );
    }
    for (let y = 1; y < size.height; y += 1) {
      positions.push(
        ...surfaceBoundaryPosition(face, 0, y, size, dimensions, inflate),
        ...surfaceBoundaryPosition(
          face,
          size.width,
          y,
          size,
          dimensions,
          inflate,
        ),
      );
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  return geometry;
}

function pixelMarkerTransform(
  point: SurfacePoint,
  dimensions: SkinPartDimensions,
  inflate: number,
  skinSize: SkinDocument["size"],
): {
  height: number;
  position: [number, number, number];
  rotation: [number, number, number];
  width: number;
} {
  const size = getSurfaceSize(
    point.surface,
    useSkinStore.getState().document.model,
    skinSize,
  );
  const position = surfaceBoundaryPosition(
    point.surface.face,
    point.x + 0.5,
    point.y + 0.5,
    size,
    dimensions,
    inflate,
  );
  const expanded = expandedDimensions(dimensions, inflate);
  switch (point.surface.face) {
    case "front":
    case "back":
      return {
        position,
        rotation: [0, point.surface.face === "back" ? Math.PI : 0, 0],
        width: expanded.width / size.width,
        height: expanded.height / size.height,
      };
    case "left":
    case "right":
      return {
        position,
        rotation: [
          0,
          point.surface.face === "left" ? Math.PI / 2 : -Math.PI / 2,
          0,
        ],
        width: expanded.depth / size.width,
        height: expanded.height / size.height,
      };
    case "top":
    case "bottom":
      return {
        position,
        rotation: [
          point.surface.face === "top" ? -Math.PI / 2 : Math.PI / 2,
          0,
          0,
        ],
        width: expanded.width / size.width,
        height: expanded.depth / size.height,
      };
  }
}

function surfaceBoundaryPosition(
  face: SkinFace,
  localX: number,
  localY: number,
  size: { width: number; height: number },
  dimensions: SkinPartDimensions,
  inflate: number,
): [number, number, number] {
  const expanded = expandedDimensions(dimensions, inflate);
  const xRatio = localX / size.width;
  const yRatio = localY / size.height;
  const epsilon = 0.004;
  const xFromLeft = -expanded.width / 2 + xRatio * expanded.width;
  const xFromBack = expanded.width / 2 - xRatio * expanded.width;
  const yFromTop = expanded.height / 2 - yRatio * expanded.height;
  const zFromBack = -expanded.depth / 2 + yRatio * expanded.depth;

  switch (face) {
    case "front":
      return [xFromLeft, yFromTop, expanded.depth / 2 + epsilon];
    case "back":
      return [xFromBack, yFromTop, -expanded.depth / 2 - epsilon];
    case "left":
      return [
        expanded.width / 2 + epsilon,
        yFromTop,
        expanded.depth / 2 - xRatio * expanded.depth,
      ];
    case "right":
      return [
        -expanded.width / 2 - epsilon,
        yFromTop,
        -expanded.depth / 2 + xRatio * expanded.depth,
      ];
    case "top":
      return [xFromLeft, expanded.height / 2 + epsilon, zFromBack];
    case "bottom":
      return [xFromLeft, -expanded.height / 2 - epsilon, zFromBack];
  }
}

function expandedDimensions(
  dimensions: SkinPartDimensions,
  inflate: number,
): SkinPartDimensions {
  return {
    width: dimensions.width + inflate * 2,
    height: dimensions.height + inflate * 2,
    depth: dimensions.depth + inflate * 2,
  };
}

function partLabel(part: SurfaceRef["part"]): string {
  return {
    head: "头部",
    body: "身体",
    rightArm: "右臂",
    leftArm: "左臂",
    rightLeg: "右腿",
    leftLeg: "左腿",
  }[part];
}
