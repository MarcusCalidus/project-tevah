/**
 * The map renderer of Project Tevah: the map in true 3D with three.js (decision 35). This file is
 * the only one other layers import from.
 *
 *   const view = mountMap(container, { quality: 'auto' });
 *
 * mounts the map into `container` (it fills it; the container decides the size) and returns a
 * MapView:
 *
 *   view.setView(playerView, plan?)  what the player may see (src/sim playerView): explored hexes, region
 *                               states, timber, crops, piles; and, if given, the season's plan (below).
 *                               Only what changed is repainted or rebuilt.
 *   view.setPlan(orders)        the orders given so far this season (the plan's `orders`, or null for
 *                               none): each member is drawn at work where the order sends them
 *                               (art/family.ts, decision 128). Only the family's figures follow it.
 *   view.setSelection(hex)      marks a hex (index) as selected, or none with null: a hex outline
 *                               that fades in. The renderer never selects by itself: the interface
 *                               decides, usually in its onHexTapped handler.
 *   view.setPath(hexes)         a path preview through these hexes (dotted, ending in a small hollow
 *                               diamond), or null for none.
 *   For the game in real time (groundmarks.ts, decision 176), in the simulation's own measure: points
 *   { x, y } in whole millimetres as the engine tells them (src/sim/rt/geometry.ts), lengths in
 *   millimetres. Each mark comes up and goes over 0.45 s (at once for reduced motion and a still map).
 *   view.setMemberMark(point)   a selected member's mark: a small hollow diamond at the feet, heavier and
 *                               in another colour than a path's end; null for none. Set it again as
 *                               often as the member moves: it is moved, not made anew, and does not fade
 *                               in again.
 *   view.setZoneMark(zone)      a work zone's outline, { centre, reachMm }, soft and uneven with gaps,
 *                               never over water or hidden land, and a faint pale wash of the area inside
 *                               it on shown land (zonewash.ts, decision 256); null for none.
 *   view.setAimMark(point)      the small hollow diamond of a path's end by itself, where an errand or a
 *                               zone is being aimed at; no route line leads to it (decision 128).
 *   view.pickPoint(cx, cy)      what lies under a point of the page (client pixels): { point, hex }, the
 *                               ground point in millimetres and its hex, or null off the map's land.
 *   view.screenOfPoint(point)   as screenOf, for a ground point in millimetres.
 *   view.onGroundTapped(fn)     fn({ point, hex }) after a short tap or click on the map's land, beside
 *                               onHexTapped (which still gets the hex, and the nearest hex just off the rim).
 *   view.onTap(fn)              fn({ x, y, touch, ground }) after every short tap or click on the map (step
 *                               29b): where in the container, whether a finger or a pen made it, and the
 *                               ground under it (null off the land).
 *   view.figureAt(x, y, touch)  the figure of the game in real time whose body lies under a point of the
 *                               container, or nearest it within 22 CSS px for a finger (rt-tap.ts): a
 *                               member's id, `neph:...` for one of the Nephilim, or null.
 *   view.followMemberMark(key)  the selected member's diamond follows the figure of that member as it is
 *                               drawn, eased between ticks, frame by frame; null takes it away.
 *   view.moveTo(hex, opts?)     moves the camera to a hex (eased unless reduced motion), optionally to
 *                               a zoom from 0 (closest) to 1 (farthest, the planning view). The view
 *                               keeps facing the way the player turned it.
 *   view.holdTurn(held)         while held, something covers the map (a panel over the game, the
 *                               closing's panels, another screen): the player's input does not turn
 *                               the view (the right button, Q and E, two fingers twisted do nothing
 *                               on it) and a turn held by a key stops. The view stays as it was;
 *                               turnNorth still works. Not held at first. Everywhere else the view
 *                               turns (decision 162, opened in step 26k) and the interface shows its
 *                               compass.
 *   view.yaw                    which way the view faces now, radians in [0, 2π): 0 north, a quarter
 *                               turn east (clockwise seen from above). North on screen points
 *                               `-yaw` from straight up, that is, a compass needle drawn for north is
 *                               turned by `-yaw` (counterclockwise by the yaw).
 *   view.facingNorth            whether the view faces north (within half a degree).
 *   view.turnNorth(opts?)       turns the view back to north the shorter way round, eased over about
 *                               half a second (camera.ts YawTurn), at once with `instant`, for
 *                               reduced motion and for a still map. The only turn the renderer makes
 *                               that is not a gesture or a key: the player asks for it.
 *   view.screenOf(hex)          where a hex's middle is on screen, in CSS pixels of the container, and
 *                               whether it is in view: for the DOM interface to anchor its labels.
 *                               No word is ever drawn in the scene.
 *   view.sceneInView()          what the camera sees now, as plain shares (inview.ts SceneReport): the
 *                               land, how near, the family's work, a smith, a herd, a market. Draws
 *                               nothing and asks for no frame; costs nothing until it is called.
 *   view.setQuality(name)       'low' | 'medium' | 'high'; view.quality is the current one.
 *   view.setPhase(phase)        'day' | 'evening' | 'auto': what the family's figures show (art/family.ts).
 *   view.onHexTapped(fn)        fn(hex) after a short tap or click on the map (never after a drag).
 *   view.onCameraChanged(fn)    fn({ x, z, zoom, planning, yaw, north }) after the camera moved or
 *                               turned, in the frame that draws it (so a compass follows the view
 *                               without a frame's delay).
 *   view.stats()                triangles, draw calls, memory: numbers for tuning.
 *   view.dispose()              removes the canvas and frees everything.
 *
 * Both subscriptions return a function that unsubscribes. The renderer reports what was tapped; it
 * never carries out an order.
 *
 * For tests the container carries data attributes: `data-map-ready` (first frame drawn),
 * `data-painted` (every sharp picture painted), `data-assets` (the model set, textures and sky loaded,
 * or given up on), `data-selected` (the selected hex index, or empty),
 * `data-zoom` (0 to 1), `data-yaw` (degrees, 0 north, 90 east, one decimal), `data-centre-hex` (the hex under the view's middle), `data-quality`,
 * `data-frames` (frames drawn so far: with nothing moving, it does not change), `data-ark` (the ark's
 * triangles drawn, 0 without an ark), `data-ark-detail` ('near', 'low' or 'far': which of the kit's
 * levels of detail shows), `data-shadow-texel` (the sun's shadow map texel on the land, world units),
 * `data-sun` (where the sun's light comes from as drawn, east, up, south, two decimals),
 * `data-herds` (the herd animals standing on the map), `data-herds-moving` (how many moved in the
 * last frame drawn: 0 while they hold still) and `data-drawn-all` ('1' once everything in the scene has
 * been drawn once, in a quiet moment if one comes within a second, so that the first turn of the view does not stall).
 *
 * With MapOptions.marks (the page's `?marks=`, for pictures and tests only, marks-demo.ts) the new
 * marks are set at fixed places and the container also carries `data-member-mark`, `data-aim-mark`
 * (`x,y` in millimetres, or empty), `data-zone-mark` (`x,y,reach`, or empty), `data-zone-strokes` (the
 * outline's strokes drawn), `data-zone-wash` (the points of the land its wash tints now, 0 while none is drawn), `data-marks-level` (how far member, zone and aim have come up, two
 * decimals each) and `data-ground-tap` (the last ground point tapped, `x,y`). Without it none of these.
 *
 * The renderer works from the map and a PlayerView only, never from the full game state.
 */

import { AmbientLight, Color, DirectionalLight, Fog, Frustum, Group, MathUtils, Matrix4, HemisphereLight, NeutralToneMapping, OrthographicCamera, PCFShadowMap, Scene, Sphere, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import type { Object3D } from 'three';
import type { FieldLook } from '../art/ground.ts';
import { warmSiteGround } from '../art/ark.ts';
import { MIST, MIST_CROWN, MIST_HOLLOW } from '../art/palette.ts';
import { HIDDEN_GROUND } from '../art/painter.ts';
import { plainOf } from './fields.ts';
import type { GroundFields } from './fields.ts';
import { THREAT_WASH, UNSAFE_WASH } from '../art/washes.ts';
import { getMap, MEMBERS } from '../sim/index.ts';
import type { GameMap, PlayerView, RtView } from '../sim/index.ts';
import type { GroundView } from '../art/ground-view.ts';
import { RtSync } from './rt-view.ts';
import type { RtCounts } from './rt-view.ts';
import { RtPoses } from './rt-poses.ts';
import { FamilyMotion } from './rt-motion.ts';
import type { MotionTime } from './rt-motion.ts';
import { NephilimMotion } from './rt-nephilim.ts';
import { TimberLoads } from './rt-loads.ts';
import type { TowShown } from './rt-loads.ts';
import { RtLoadsLayer } from './rt-loads-draw.ts';
import { Trunks } from './rt-trunks.ts';
import { arkInputOf } from './ark.ts';
import { mmOfScene } from './coords.ts';
import type { Driven } from './figures.ts';
import type { MeshStandardMaterial, Texture } from 'three';
import { CameraDriver, CameraRig, facesNorth, OpeningView } from './camera.ts';
import type { HullBox } from './camera.ts';
import { hexCentre, mapRect, sceneOfMm, unitsOfMm } from './coords.ts';
import type { MmPoint } from './coords.ts';
import { HeightGrid } from './heights.ts';
import { MapInput } from './input.ts';
import { Marks } from './marks.ts';
import { Crops } from './crops.ts';
import { groundLayers, loadCatalog, loadSky, TextureStore } from './assets.ts';
import { loadModels } from './modelfiles.ts';
import { standInLibrary } from './models.ts';
import { grassFade, ObjectLayer } from './objects.ts';
import { Overlay } from './overlay.ts';
import { PaintQueue } from './painting.ts';
import type { PaintTag } from './painting.ts';
import { groundHit, pickGround, pickHex } from './pick.ts';
import type { GroundPick } from './pick.ts';
import type { MarksReading } from './groundmarks.ts';
import { GroundMarks, readMarks, wornWays, zoneGround, zoneSeed } from './groundmarks.ts';
import { demoMarks } from './marks-demo.ts';
import type { MarksDemo } from './marks-demo.ts';
import { familyOf } from './figures.ts';
import { Planning, PLANNING_RIM } from './planning.ts';
import { deviceFacts } from './device.ts';
import { guessQuality, isQualityName, QUALITIES, softwareRenderer } from './quality.ts';
import type { QualityName } from './quality.ts';
import { skirtMesh, skirtRect } from './skirt.ts';
import { patchObject, shared } from './shaders.ts';
import { ENV, exposureFor, HEMI, LightFader, lightFor, Ramp, SHADOW_INTENSITY, shadowTuning, SHADOW_SOFT_FAR, SKY_FILL, strength, SUN } from './lighting.ts';
import { tone } from './standins.ts';
import { SHADOW_LAYER, Terrain } from './terrain.ts';
import { Figures } from './figures.ts';
import { Herds } from './herds.ts';
import { ArkLayer } from './ark.ts';
import type { ArkInput } from './ark.ts';
import { fieldsFor, shownAt, shownAtFor, shownHex } from './explored.ts';
import { BOUNCE_TONE, SKY_FILL_TONE, SKY_SHADE_TONE, SUN_FROM, SUN_TONE } from '../art/light.ts';
import { setContactLevel } from './contact.ts';
import { riverCourse } from '../art/placement.ts';
import { showPlots } from '../art/plots.ts';
import { plannedOrders } from '../art/family.ts';
import type { Phase, PlannedOrders } from '../art/family.ts';
import { riverGeometry, riverMesh, skyEnvironment } from './water.ts';
import { rtSightsOf, sceneReport, sightsOf } from './inview.ts';
import { figureNearest, MOUSE_SLOP_PX, TOUCH_SLOP_PX } from './rt-tap.ts';
import type { ScreenFigure } from './rt-tap.ts';
import { DOING_PICTURES } from '../art/rt-family.ts';
import type { SceneReport, Sights } from './inview.ts';

export type { QualityName } from './quality.ts';
export type { Phase, PlannedOrders } from '../art/family.ts';
export { QUALITY_NAMES } from './quality.ts';
export type { ModelKind } from './models.ts';
export type { SceneReport, WorkKind } from './inview.ts';
export type { MmPoint } from './coords.ts';
export type { GroundPick } from './pick.ts';
export type { MarksDemo } from './marks-demo.ts';
export { MOUSE_SLOP_PX, TOUCH_SLOP_PX } from './rt-tap.ts';
export { MARKS_DEMOS, isMarksDemo } from './marks-demo.ts';
export type { ArkInput } from './ark.ts';
export { arkInputOf } from './ark.ts';
export { WORK_KINDS } from './inview.ts';
export { MODEL_KINDS } from './models.ts';

export interface MapOptions {
  /** The map; the simulation's one fixed map by default. */
  readonly map?: GameMap;
  /** A quality level, or 'auto' (default) for the cautious guess. */
  readonly quality?: QualityName | 'auto';
  /** No animation at all and every picture painted before the first frame (for screenshots). */
  readonly still?: boolean;
  /** Load the model set, textures and sky that assets/manifest.json lists (default true); false keeps the stand-ins. */
  readonly assets?: boolean;
  /**
   * For pictures and browser tests only (the page's `?marks=`): the new marks set at fixed places
   * (marks-demo.ts), and the container's data attributes that say what they hold. Off by default.
   */
  readonly marks?: MarksDemo;
  /** The hex the camera first looks at (home by default) and the first zoom (0 closest to 1 farthest); `yaw` (radians, as `view.yaw`) is the way it first faces (north by default). */
  readonly start?: { readonly hex?: number; readonly zoom?: number; readonly toward?: number; readonly yaw?: number };
}

export interface CameraInfo {
  readonly x: number;
  readonly z: number;
  readonly zoom: number;
  readonly planning: number;
  /** Which way the view faces, radians in [0, 2π): 0 north, a quarter turn east. */
  readonly yaw: number;
  /** Whether the view faces north (within half a degree). */
  readonly north: boolean;
}

export interface RenderStats {
  readonly quality: QualityName;
  readonly triangles: number;
  readonly calls: number;
  readonly frames: number;
  readonly geometries: number;
  readonly textures: number;
  readonly objectInstances: number;
  readonly terrainTriangles: number;
  readonly textureMB: number;
  readonly shadowMB: number;
  /** The ark's instances and triangles shown, and whether its far stand-ins are in use. */
  readonly arkTriangles: number;
  readonly arkFar: boolean;
  /** Meshes of the marks of the game in real time drawn now (groundmarks.ts): 0 while none is set. */
  readonly groundMarks: number;
  /** The zone's washes drawn now (zonewash.ts; on the land by the ground's shader, no mesh of its own): 0 without a zone, 1 with one, 2 while one place gives way to another. */
  readonly zoneWash: number;
}

/** The parts of a `setRtView` call that are timed (RtStats.parts). */
export type RtPart = 'keys' | 'ground' | 'land' | 'fields' | 'cover' | 'people' | 'ark' | 'eight';

/** The game's time as the map is told it with each view of the game in real time. */
export interface RtTime {
  readonly running: boolean;
  readonly speed: 1 | 2 | 4;
}

/** A figure of the game in real time as the map draws it (for tests). */
export interface RtFigure {
  /** The member's id, or `neph:<region>:<n>` for a figure of the Nephilim. */
  readonly key: string;
  readonly body: string;
  /** Where it is drawn, millimetres (as the view's points). */
  readonly x: number;
  readonly y: number;
  /** Which way it faces (it looks along (sin, cos) in x and y). */
  readonly rotation: number;
  readonly move: string;
  /** Whether it holds the calm frame of its movement (the game is paused, or nothing may move). */
  readonly calm: boolean;
  /** 0 to 1: how far it is faded in. */
  readonly alpha: number;
}

/** What one of the eight pulls (MapView.rtLoads, step 25c). */
export interface RtLoad {
  readonly key: string;
  readonly prop: 'log' | 'sledge' | null;
  readonly alpha: number;
  readonly laden: number;
  readonly front: MmPoint;
  readonly back: MmPoint;
  readonly pulling: boolean;
}

/** The counters of the game in real time (MapView.rtStats). */
export interface RtStats extends RtCounts {
  /** How often the places of a hex were worked out (rt-poses.ts). */
  readonly places: number;
  /** How often the building ground's gear was laid again. */
  readonly gear: number;
  /** How often the ark placed or took away a piece. */
  readonly arkChanged: number;
  /** How often the village people were placed. */
  readonly villagerBuilds: number;
  /** How often the mist's points were laid (only where the land shown changed). */
  readonly mistBuilds: number;
  /** The most each part of a `setRtView` call took, milliseconds: the keys, the ground the figures walk round, the land (mist and washes), the fields, the objects, the village people, herds and Nephilim, the ark and its gear, the eight. */
  readonly parts: Readonly<Record<RtPart, number>>;
  /** Figures placed at once: on the first view, a return or a load; while paused; under reduced motion. */
  readonly placedAtOnce: { readonly reset: number; readonly paused: number; readonly reduced: number };
  /** The Nephilim: places changed by walking, fadings away, comings back, and figures cut at once (never wanted). */
  readonly nephilim: { readonly gaveWay: number; readonly faded: number; readonly came: number; readonly cut: number };
  /** What the last `setRtView` took, and the most any took, milliseconds. */
  readonly lastMs: number;
  /** The map's own timers waiting now (work ahead, the figures', the mist's and the water's frames, a frame soon): none once it is disposed. */
  readonly timers: number;
  readonly mostMs: number;
  /** Every `setRtView` call since the last restart that took more than `RT_SLOW_MS` (the latest 200): its tick, what was due, its parts. */
  readonly slow: readonly RtSlow[];
  /** The ground's painter since the map was mounted: jobs queued and milliseconds painted, by what asked (painting.ts `PaintTag`). */
  readonly painter: Readonly<Record<PaintTag, { readonly jobs: number; readonly ms: number }>>;
}

/** A `setRtView` call over `RT_SLOW_MS` (RtStats.slow). */
export interface RtSlow {
  readonly tick: number;
  readonly ms: number;
  /** The layers that were due (rt-view.ts `RtDue`), and whether the ark's current stage changed. */
  readonly due: readonly string[];
  readonly parts: Readonly<Record<RtPart, number>>;
  /** Where the land was due: its parts (the fields, the reveal, the terrain's reshape, the river, the shown hexes painted, the marks, the overlay). */
  readonly land?: Readonly<Record<string, number>>;
}

/** A `setRtView` call longer than this is kept in RtStats.slow, milliseconds (the aim of step 25b). */
export const RT_SLOW_MS = 8;

/** A short tap or click on the map (MapView.onTap). */
export interface MapTap {
  /** Where, CSS pixels of the map's container. */
  readonly x: number;
  readonly y: number;
  /** Whether a finger or a pen made it (not a mouse). */
  readonly touch: boolean;
  /** The ground under it, or null off the map's land. */
  readonly ground: GroundPick | null;
}

/** A work zone's outline as the map takes it: the zone's point and its reach, in millimetres. */
export interface ZoneMark {
  readonly centre: MmPoint;
  readonly reachMm: number;
}

export interface MapView {
  /**
   * The view, and the plan's orders if given (otherwise the last ones given stay). The view is the
   * whole state: its ark wins over an earlier `setArk`, also when its stages are older.
   */
  setView(view: PlayerView, plan?: PlannedOrders | null): void;
  /**
   * The game in real time (step 25b): the view of the engine in ticks and the game's time, up to 40
   * times a second. Everything on the map follows it: the land and the mist, the washes, the fields
   * and crops, standing timber, piles, the ark and its gear, the herds, the village people, the
   * Nephilim (who keep more than two hexes from every member at every tick) and the eight, who walk
   * the ways and work at their places, eased between ticks. Each layer is keyed by what it reads, so a
   * call in which only the members moved does no work beyond them (`rtStats`). `setView` stays for the
   * turn-based game; a map is fed by one or the other.
   */
  setRtView(view: RtView, time: RtTime): void;
  /** For tests: where each figure of the game in real time is drawn (millimetres) and what it plays: the eight, then the Nephilim. */
  rtFigures(): readonly RtFigure[];
  /** For tests: what each of the eight pulls (step 25c: a log or a sledge, how far faded in, its front and back ends in millimetres). */
  rtLoads(): readonly RtLoad[];
  /** For tests and the numbers: how often each layer was due, what the last `setRtView` cost, and the Nephilim's giving way. With `restart` the most any call and each part took start again from 0 after they are read. */
  rtStats(restart?: boolean): RtStats;
  /**
   * Only the ark, from what is built (the design and the stages' progress: `arkInputOf` makes it of
   * either engine's view); the gear and everything else stay as the last view set them. Only the
   * pieces that changed are placed, and a piece set while the player watches comes up in place. It
   * wins over the last view's ark until the next `setView`: `setPlan` and the kit's arrival keep it.
   */
  setArk(input: ArkInput): void;
  /** The orders given so far this season (the plan's `orders`), or null: the family is drawn at the work they name. */
  setPlan(plan: PlannedOrders | null): void;
  /** The ark's next change stands at once, however small: call before the view of a loaded game, a new campaign or a return to an earlier year. */
  arkStandsNext(): void;
  setSelection(hex: number | null): void;
  setPath(hexes: readonly number[] | null): void;
  /** A selected member's diamond at a point in millimetres, or none. Cheap to set again as the member moves. */
  setMemberMark(point: MmPoint | null): void;
  /** A work zone's outline, or none. */
  setZoneMark(zone: ZoneMark | null): void;
  /** The diamond of a path's end by itself at the point being aimed at, or none. */
  setAimMark(point: MmPoint | null): void;
  /** The ground under a point of the page (client pixels): its point in millimetres and its hex; null off the map's land. */
  pickPoint(clientX: number, clientY: number): GroundPick | null;
  /** Where a ground point (millimetres) is on screen, in CSS pixels of the container, and whether it is in view. */
  screenOfPoint(point: MmPoint): { x: number; y: number; visible: boolean } | null;
  moveTo(hex: number, options?: { zoom?: number; instant?: boolean }): void;
  /**
   * Notes where the camera stands and returns what puts it back there at once. A search that measures by instant moves (the jump to a
   * member, step 37) puts it back before its one eased move, so that the player sees the map go from where it stood.
   */
  holdCamera(): () => void;
  /** Something covers the map (held) or not: while held the player's input does not turn the view, and a turn held by a key stops. */
  holdTurn(held: boolean): void;
  /** Which way the view faces now, radians in [0, 2π): 0 north, a quarter turn east (clockwise seen from above). */
  readonly yaw: number;
  /** Whether the view faces north (within half a degree). */
  readonly facingNorth: boolean;
  /** Turns the view back to north the shorter way, eased unless `instant`, reduced motion or a still map. */
  turnNorth(options?: { instant?: boolean }): void;
  screenOf(hex: number): { x: number; y: number; visible: boolean } | null;
  /** What the camera sees now (inview.ts): plain numbers for the controller, which hands them on to the sound. */
  sceneInView(): SceneReport;
  setQuality(name: QualityName): void;
  /** What the family is shown doing: the day's work, the evening, or 'auto' (art/family.ts eveningShown). */
  setPhase(phase: Phase): void;
  /**
   * For tests: the fields over the ground at a point (scene x, z) as the shaders read them now
   * (fields.ts, overlay.ts): the mist's stored byte (0 to 1) and the two washes' strengths (0 to 1).
   */
  probeField(x: number, z: number): { mist: number; threatened: number; unsafe: number };
  /** For tests, beside probeField: where a ground point in scene units (x, z, on the land as drawn) is on the screen, CSS pixels (screenOfPoint takes millimetres). */
  screenOfScene(x: number, z: number): { x: number; y: number; visible: boolean };
  /** For tests: whether the mist's drift stands still (reduced motion, a still picture) and its clock now, seconds. */
  readonly mistClock: { readonly still: boolean; readonly time: number };
  readonly quality: QualityName;
  onHexTapped(fn: (hex: number) => void): () => void;
  /** fn({ point, hex }) after a short tap or click on the map's land (never after a drag). */
  onGroundTapped(fn: (pick: GroundPick) => void): () => void;
  /** fn after every short tap or click on the map (never after a drag), on the land or off it: where, by what, and the ground under it. */
  onTap(fn: (tap: MapTap) => void): () => void;
  /**
   * The game in real time: the figure (one of the eight, or of the Nephilim as `neph:...`) whose body, as drawn now, lies under a point
   * of the container (CSS pixels), or with a finger or a pen (`touch`) nearest it within TOUCH_SLOP_PX (22, CONTRIBUTING section 4), with
   * a mouse within MOUSE_SLOP_PX (rt-tap.ts); where two do, the nearer to the point. Null where none does, and in the planning view, where
   * no figure is drawn.
   */
  figureAt(x: number, y: number, touch: boolean): string | null;
  /** The selected member's diamond at the feet of that member's figure as it is drawn, following it frame by frame; null: none. */
  followMemberMark(key: string | null): void;
  /** For tests: where the marks of the game in real time stand now, millimetres (the member's where its figure was last drawn), and the figure the member's follows, with how far each mark has come up (levels, 0 to 1) and the strokes of the zone's outline (zoneStrokes, 0 without a zone), and the points of the land the zone's wash tints now (zoneWash, WASH_STEP apart, 0 while none is drawn) with how far it has come up (washLevel). */
  marksNow(): { readonly member: MmPoint | null; readonly follows: string | null; readonly zone: ZoneMark | null; readonly aim: MmPoint | null; readonly zoneWash: number; readonly washLevel: number } & MarksReading;
  onCameraChanged(fn: (info: CameraInfo) => void): () => void;
  stats(): RenderStats;
  dispose(): void;
}

/** How far beyond the map's rim the land goes on (it fades into haze there). */
const MARGIN = 2;
/**
 * Direction towards the sun (art/light.ts): the morning sun in the south-east, fairly low (about 43
 * degrees). Slopes shade, everything that stands casts a long, soft shadow up and to the left, and
 * the sides that face the view (the ark's long wall, the house fronts) and the ark's east end are
 * lit. All shadows on the map fall one way.
 */
const SUN_DIR = new Vector3(SUN_FROM.east, SUN_FROM.up, SUN_FROM.south).normalize();
/** Points of the view (shares of its width and height) whose ground the sun's shadow must cover. */
const SHADOW_PROBES: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.5, 0],
  [1, 0],
  [0, 0.5],
  [1, 0.5],
  [0, 1],
  [0.5, 1],
  [1, 1],
];
/** How far the sun's shadow camera stands from the point the view looks at, world units. */
const SUN_DISTANCE = 40;
/**
 * The sun's shadow camera is turned so that its x axis runs along the view's across direction (east
 * when the view faces north) as seen from the sun: the view's footprint (wide across the view) then
 * fills its square shadow map with less waste than with the camera's default up, about a sixth more
 * texels on the land at every zoom. Only the shadow map's own framing turns with the view: the sun
 * stays where it is, and all shadows fall one way on the land at every yaw.
 */
function sunUp(yaw: number, out: Vector3): Vector3 {
  const across = new Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  across.addScaledVector(SUN_DIR, -across.dot(SUN_DIR)).normalize();
  return out.crossVectors(SUN_DIR, across).normalize();
}
/** The zoom the map opens at (home at a middle distance), where every tree and figure is shown in low detail from, and up to which small things cast shadows (camera.ts: the first ZOOM_CLOSE of the range is the people's stretch). */
const START_ZOOM = 0.53;
const FAR_TREES_FROM = 0.68;
const SMALL_SHADOWS_UNTIL = 0.62;
/** More ticks than one frame of the controller runs (src/app/rt/clock.ts MAX_TICKS_PER_FRAME): a view that far on while the game runs is a loaded game. */
const MAX_TICKS_AT_ONCE = 8;
/** The work done ahead between frames (the building ground's ground, the lines of the ways): milliseconds in one slice, and between slices. */
const WARM_SLICE_MS = 3;
const WARM_EVERY_MS = 20;
/**
 * How long the one draw of everything waits for a quiet moment once the models are in and the ground is painted, milliseconds (step 36).
 * Counted from the first try that sees the ground painted (up to 400 ms after it was), and the tries come 400 ms apart: so, moving or
 * not, it runs about 1.2 to 1.6 s after the ground is painted, later only if a timer is late. Short beside the title's wait for it, and
 * long enough that a map that only settles after its last paint (a camera easing in, the last frames of the paint) gets its quiet moment.
 */
const DRAW_ALL_QUIET_MS = 1000;
/** Frames a second while a figure moves: on most devices, and at the low level. */
const FIGURE_FPS = 30;
const FIGURE_FPS_LOW = 20;
/** Least time between two frames that only show freshly painted ground, milliseconds. */
const PAINT_FRAME_MS = 300;
/** Interval of the water's shimmer frames, milliseconds. */
const SHIMMER_MS = 90;
/** Metres to scene units, and the figures' height and half breadth in metres as a tap reads them (rt-tap.ts): the eight, and the Nephilim, drawn a head taller and much broader. */
const FIGURE_M = 1 / 20;
const MEMBER_TALL_M = 1.75;
const MEMBER_HALF_M = 0.3;
const NEPHILIM_TALL_M = 2.05;
const NEPHILIM_HALF_M = 0.45;
/** Interval of the frames that only move the mist's slow drift (where the level draws them), milliseconds. */
const MIST_MS = 200;

export function mountMap(container: HTMLElement, options: MapOptions = {}): MapView {
  const map = options.map ?? getMap();
  const still = options.still === true;
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = (): boolean => still || motionQuery.matches;

  // ----- Renderer and quality -----
  const canvas = document.createElement('canvas');
  canvas.className = 'map-canvas';
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.append(canvas);
  const probeGl = canvas.getContext('webgl2', { antialias: false });
  const facts = deviceFacts(probeGl);
  const guessed = guessQuality(facts);
  // Without a graphics chip every frame costs the processor dearly: the family holds its calm frames there.
  const figuresMove = !softwareRenderer(facts);
  probeGl?.getExtension('WEBGL_lose_context')?.loseContext();
  // A context once asked for cannot change its options: use a fresh canvas for the renderer.
  canvas.remove();
  const glCanvas = document.createElement('canvas');
  glCanvas.className = 'map-canvas';
  for (const [k, v] of Object.entries({ display: 'block', width: '100%', height: '100%', touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none' })) glCanvas.style.setProperty(k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), v);
  container.append(glCanvas);
  let quality = QUALITIES[isQualityName(options.quality) ? options.quality : guessed];

  const renderer = new WebGLRenderer({ canvas: glCanvas, antialias: quality.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: still });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = exposureFor(quality.name);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = true;

  // ----- The scene -----
  const haze = tone('sky', 'pale').lerp(tone('paper', 'base'), 0.25);
  const scene = new Scene();
  scene.background = haze;
  scene.fog = new Fog(haze, 10, 60);
  // Low mist: the palette's fog tone mixed towards the sky's haze, so it reads as cloud, never as snow.
  shared.uMist.value.set(MIST);
  shared.uMistCrown.value.set(MIST_CROWN);
  shared.uMistHollow.value.set(MIST_HOLLOW);
  // The one plain tone of hidden land, toward which the ground turns at the frontier (fields.ts).
  shared.uPlain.value.set(HIDDEN_GROUND);
  // The region washes (art/washes.ts).
  shared.uThreat.value.set(THREAT_WASH);
  shared.uUnsafe.value.set(UNSAFE_WASH);
  shared.uEdge.value.copy(haze);
  const rect = mapRect(map);
  shared.uMapRect.value.set(rect.x0, rect.z0, rect.x1, rect.z1);

  // A warm morning sun and a cool sky in the shade (art/light.ts): lit and shaded faces separate by colour too.
  const sun = new DirectionalLight(new Color(SUN_TONE), SUN);
  // Bias, normal bias and softness follow the shadow map's texel as it is fitted to the view (fitShadow).
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = SHADOW_SOFT_FAR;
  // A cast shadow is lit by the sky, as a face turned from the sun is (lighting.ts SHADOW_INTENSITY).
  sun.shadow.intensity = SHADOW_INTENSITY;
  // The sun's shadow camera also sees the land's coarse shadow caster (terrain.ts), which the view does not draw.
  sun.shadow.camera.layers.enable(SHADOW_LAYER);
  scene.add(sun, sun.target);
  const sky = new HemisphereLight(new Color(SKY_SHADE_TONE), new Color(BOUNCE_TONE), HEMI);
  /** Where the sky's environment does not light the scene (the low level, and the others until it has loaded): an even light in its tone instead (art/light.ts SKY_FILL_TONE). */
  const skyFill = new AmbientLight(new Color(SKY_FILL_TONE), SKY_FILL);
  scene.add(sky, skyFill);
  // The map is lit in its final strength from the first frame (lighting.ts); the sky's picture, when it
  // comes, takes the fill's place over a fade.
  let skyPicture: Texture | null = null;
  const lights = new LightFader(lightFor(quality.name, false));
  const groundDetail = new Ramp(0);
  /** The tone mapping's exposure: the low level's own, faded as the lights are (lighting.ts EXPOSURE_LOW). */
  const exposure = new Ramp(exposureFor(quality.name));
  const RIVER_ENV = 1;
  const applyLights = (): void => {
    const l = lights.current;
    renderer.toneMappingExposure = exposure.value;
    sun.intensity = l.sun;
    sky.intensity = l.hemi;
    skyFill.intensity = l.fill;
    scene.environmentIntensity = l.env;
    const share = l.env / ENV;
    (river.material as MeshStandardMaterial).envMapIntensity = RIVER_ENV * share;
    ark.setSkyLit(share);
    container.dataset['light'] = strength(l).toFixed(4);
    container.dataset['lightSky'] = share.toFixed(3);
    container.dataset['exposure'] = exposure.value.toFixed(4);
  };
  /** Where the lights go for the level as it is now (a still picture goes there at once). */
  const settleLights = (instant = still): void => {
    lights.to(lightFor(quality.name, skyPicture !== null), instant);
    exposure.to(exposureFor(quality.name), instant);
    if (instant) applyLights();
    invalidate();
  };
  const applyShadow = (): void => {
    sun.castShadow = quality.shadowMap > 0;
    // The contact shadows under people and animals are darker where the sun casts none (contact.ts).
    setContactLevel(sun.castShadow);
    if (quality.shadowMap > 0 && sun.shadow.mapSize.x !== quality.shadowMap) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    }
  };
  applyShadow();

  let frames = 0;
  let pending = false;
  let disposed = false;
  const invalidate = (): void => {
    if (pending || disposed) return;
    pending = true;
    requestAnimationFrame(frame);
  };

  // Pictures that finish painting ask for a frame, but at most a few times a second: on a slow
  // device a frame costs more than the painting of a tile, and the land fills in just as well.
  let soonTimer = 0;
  const invalidateSoon = (): void => {
    if (still) {
      invalidate();
      return;
    }
    if (soonTimer || disposed) return;
    soonTimer = window.setTimeout(() => {
      soonTimer = 0;
      invalidate();
    }, PAINT_FRAME_MS);
  };
  const queue = new PaintQueue(10, () => {
    container.dataset['painted'] = terrain.refined ? '1' : '0';
    invalidateSoon();
  });
  const ground = new Group();
  const groundRect = { x0: rect.x0 - MARGIN, z0: rect.z0 - MARGIN, x1: rect.x1 + MARGIN, z1: rect.z1 + MARGIN };
  // Hidden land lies level under the mist (heights.ts reveal): before any view, all but home and the building ground.
  let shownNow = (hex: number): boolean => shownHex(map, null, hex);
  // The land's features as told (art/features.ts, step 26i), before the land is sampled from them.
  showPlots(map, shownNow);
  let heights = HeightGrid.forMap(map, groundRect, quality.meshStep);
  const level = heights.smoothed();
  const overlay = new Overlay(map, invalidate);
  overlay.set(fieldsFor(map, null), true);
  heights.reveal(map, shownNow, plainOf(fieldsFor(map, null)));
  const terrain = new Terrain(map, heights, quality, queue, overlay.rect, invalidateSoon);
  terrain.setShown(shownNow, []);
  terrain.setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  terrain.build();
  ground.add(terrain.group);
  // The land's skirt (skirt.ts): the margin's tone carried on out of the view, so that no corner of it shows the ground's end. A little
  // under the lowest ground of the margin's outer band, so that it never shows through the land.
  {
    let low = Infinity;
    const { hole } = skirtRect(groundRect);
    for (let t = 0; t <= 1.0001; t += 1 / 400) {
      for (const [x, z] of [
        [groundRect.x0 + (groundRect.x1 - groundRect.x0) * t, groundRect.z0],
        [groundRect.x0 + (groundRect.x1 - groundRect.x0) * t, groundRect.z1],
        [groundRect.x0, groundRect.z0 + (groundRect.z1 - groundRect.z0) * t],
        [groundRect.x1, groundRect.z0 + (groundRect.z1 - groundRect.z0) * t],
        [hole.x0 + (hole.x1 - hole.x0) * t, hole.z0],
        [hole.x0 + (hole.x1 - hole.x0) * t, hole.z1],
        [hole.x0, hole.z0 + (hole.z1 - hole.z0) * t],
        [hole.x1, hole.z0 + (hole.z1 - hole.z0) * t],
      ] as const)
        low = Math.min(low, heights.at(x, z));
    }
    ground.add(skirtMesh(groundRect, (Number.isFinite(low) ? low : 0) - 0.02));
  }
  const env = skyEnvironment(renderer);
  const river = riverMesh(map, heights, env);
  ground.add(river);
  const library = standInLibrary();
  const objects = new ObjectLayer(map, library, heights, quality);
  objects.buildStatic();
  ground.add(objects.group);
  const ark = new ArkLayer(map, heights, quality);
  ground.add(ark.group);
  const figures = new Figures(map, heights, quality);
  figures.setStill(still);
  ground.add(figures.group);
  // The herds in the settlements' pens, moving under the same gates as the figures (herds.ts).
  const herds = new Herds(map, heights, quality);
  herds.setStill(still);
  ground.add(herds.group);
  // Timber moved by hand in the game in real time (step 25c): the logs and sledges pulled, and their
  // ropes. Made at the first view of the game in real time (`loadsNow`), never on a map without one.
  let loadsLayer: RtLoadsLayer | null = null;
  const loadsNow = (): RtLoadsLayer => {
    if (loadsLayer) return loadsLayer;
    const made = new RtLoadsLayer(heights, quality);
    made.useLog(library, MEMBERS);
    ground.add(made.group);
    container.dataset['loadsBuilt'] = String(made.counts.builds);
    loadsLayer = made;
    return made;
  };
  scene.add(ground);
  // The planning picture reaches a little beyond the map's rim, where the rim's mist closes over it (planning.ts PLANNING_RIM).
  const planning = new Planning(map, { x0: rect.x0 - PLANNING_RIM, z0: rect.z0 - PLANNING_RIM, x1: rect.x1 + PLANNING_RIM, z1: rect.z1 + PLANNING_RIM }, quality.name === 'low' ? 40 : 56, queue, invalidate);
  planning.setShown(shownNow, []);
  planning.paint(30);
  scene.add(planning.mesh);
  const marks = new Marks(map, heights, 0);
  // The marks of the game in real time, beside the old ones (groundmarks.ts); nothing is drawn until one is set.
  // The worn paths as the land is told at each moment (art/features.ts).
  const groundMarks = new GroundMarks(heights, 0, zoneGround(map, null), (x, z, tx, tz) => wornWays(map).beside(x, z, tx, tz));
  scene.add(groundMarks.group);
  /** The page's `?marks=` hook (marks-demo.ts): only then are the marks' data attributes written. */
  const marksHook = options.marks;
  /** What the marks were last given, in millimetres, for the hook's attributes. */
  const marksGiven: { member: MmPoint | null; zone: ZoneMark | null; aim: MmPoint | null } = { member: null, zone: null, aim: null };
  const mmText = (p: MmPoint | null): string => (p ? `${p.x},${p.y}` : '');
  const reportMarks = (): void => {
    if (!marksHook) return;
    const st = groundMarks.state;
    const put = (key: string, value: string): void => {
      if (container.dataset[key] !== value) container.dataset[key] = value;
    };
    put('memberMark', st.member ? mmText(marksGiven.member) : '');
    put('aimMark', st.aim ? mmText(marksGiven.aim) : '');
    put('zoneMark', st.zone && marksGiven.zone ? `${mmText(marksGiven.zone.centre)},${marksGiven.zone.reachMm}` : '');
    put('zoneStrokes', String(st.zone ? st.zone.strokes : 0));
    put('zoneWash', String(groundMarks.washReading.points));
    put('marksLevel', [st.levels.member, st.levels.zone, st.levels.aim].map((v) => v.toFixed(2)).join(','));
  };
  const validMm = (p: MmPoint | null): MmPoint | null => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null);
  const crops = new Crops(map, heights);
  ground.add(crops.mesh);
  const exploredOf = (view: GroundView) => (hex: number): boolean => (view.explored[hex] ?? 0) > 0;
  scene.add(marks.group);

  // ----- Camera and input -----
  // The camera looks at the smoothed relief and stays clear of the land as drawn (camera.ts CLEARANCE).
  const rig = new CameraRig(rect, (x, z) => level.at(x, z), { land: (x, z) => heights.at(x, z), landRect: groundRect });
  /** Something covers the map (MapView.holdTurn): the player's input does not turn the view. */
  let turnHeld = false;
  const startHex = options.start?.hex ?? map.home;
  const startAt = hexCentre(map, startHex);
  // Part of the way towards another hex, to frame two places at once (home and the building ground).
  if (options.start?.toward !== undefined && map.hexes[options.start.toward]) {
    const t = hexCentre(map, options.start.toward);
    startAt.x += (t.x - startAt.x) * 0.6;
    startAt.z += (t.z - startAt.z) * 0.6;
  }
  const opening = new OpeningView(rig, { x: startAt.x, z: startAt.z, zoom: options.start?.zoom ?? START_ZOOM, yaw: options.start?.yaw ?? 0 });
  // The camera's state and what is under way (camera.ts): the yaw changes only by the player's input and the turn to north the player asks for.
  const driver = new CameraDriver(rig, { x: startAt.x, z: startAt.z, dist: 10, yaw: options.start?.yaw ?? 0 });
  let lastCam = '';
  /** The hull the camera has not taken on yet (arkToPlanning), or undefined while it has the latest. */
  let pendingHull: HullBox | null | undefined;
  let width = 1;
  let height = 1;
  const resize = (): void => {
    const r = container.getBoundingClientRect();
    width = Math.max(1, Math.round(r.width));
    height = Math.max(1, Math.round(r.height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatioCap));
    renderer.setSize(width, height, false);
    rig.resize(width, height);
    // The planning view's scale for this size: the marks keep their least size there.
    groundMarks.setPlanningScale(rig.pxPerUnit(rig.distOf(1)));
    // Until the camera has been moved, the opening view is set again for the new size.
    driver.set(opening.afterResize(driver.state));
    // The zoom and the hex in the middle belong to the size too: report them again on the next frame.
    lastCam = '';
    invalidate();
  };
  resize();

  const heightAtPoint = (x: number, z: number): number => heights.at(x, z);
  const planningAmount = (): number => rig.planningOf(driver.state.dist);
  const pickAt = (px: number, py: number): number => {
    const flat = planningAmount() > 0.5;
    return pickHex(map, rig.ray(driver.state, px, py), heightAtPoint, flat ? 0 : null, map);
  };

  const tapped = new Set<(hex: number) => void>();
  const groundTapped = new Set<(pick: GroundPick) => void>();
  const tappedAt = new Set<(tap: MapTap) => void>();
  const groundAt = (px: number, py: number): GroundPick | null => pickGround(map, rig.ray(driver.state, px, py), heightAtPoint, planningAmount() > 0.5 ? 0 : null);
  const moved = new Set<(info: CameraInfo) => void>();
  const input = new MapInput(glCanvas, {
    rig,
    state: () => driver.state,
    jump: (s) => {
      opening.release();
      driver.jump(s);
      invalidate();
    },
    glide: (s) => {
      opening.release();
      driver.glide(s, reduced());
      invalidate();
    },
    turnHeld: () => turnHeld,
    reduced,
    spin: (dir, t) => {
      // Under a cover no steady turn starts (a key let go there may leave the other one held).
      if (dir !== 0 && turnHeld) return;
      if (dir !== 0) opening.release();
      driver.spin(dir, t);
      invalidate();
    },
    // The land under the pointer, so the very point grabbed stays under it (the level picture in the planning view).
    anchor: (px, py) => (planningAmount() > 0.5 ? rig.onPlane(driver.state, px, py, 0) : (groundHit(rig.ray(driver.state, px, py), heightAtPoint) ?? rig.onPlane(driver.state, px, py, 0))),
    tap: (px, py, type) => {
      const ground = groundTapped.size > 0 || tappedAt.size > 0 || marksHook ? groundAt(px, py) : null;
      if (ground) {
        if (marksHook) container.dataset['groundTap'] = mmText(ground.point);
        for (const fn of groundTapped) fn(ground);
      }
      for (const fn of tappedAt) fn({ x: px, y: py, touch: type !== undefined && type !== 'mouse', ground });
      const hex = pickAt(px, py);
      if (hex < 0) return;
      for (const fn of tapped) fn(hex);
    },
  });

  // ----- Shimmer and frames -----
  let shimmerTimer = 0;
  // The shimmer is drawn only while explored water is in view (and the page is shown and motion allowed).
  // The river as told (art/features.ts): found again when land is told (landFrom).
  const riverPoints = (): Vector3[] => riverCourse(map).rivers.flat().map((p) => new Vector3(p.x, heights.at(p.x, p.y), p.y));
  let waterPoints = riverPoints();
  const viewFrustum = new Frustum();
  const viewMatrix = new Matrix4();
  let waterInView = false;
  const findWater = (): void => {
    viewMatrix.multiplyMatrices(rig.camera.projectionMatrix, rig.camera.matrixWorldInverse);
    viewFrustum.setFromProjectionMatrix(viewMatrix);
    waterInView = waterPoints.some((p) => viewFrustum.containsPoint(p) && shownAt(map, lastView, p.x, p.z));
  };
  const shimmerWanted = (): boolean => quality.shimmer && waterInView && !reduced() && document.visibilityState === 'visible' && planningAmount() < 1;
  const shimmer = (): void => {
    shimmerTimer = 0;
    if (disposed || !shimmerWanted()) return;
    shared.uTime.value = performance.now() / 1000;
    invalidate();
    shimmerTimer = window.setTimeout(shimmer, SHIMMER_MS);
  };
  const startShimmer = (): void => {
    if (!disposed && !shimmerTimer && shimmerWanted()) shimmerTimer = window.setTimeout(shimmer, SHIMMER_MS);
  };
  if (still) shared.uTime.value = 12.3;

  // ----- The mist's drift -----
  // The mist's clock runs only while motion is allowed, by the time between frames (never more than a
  // tenth of a second at once), so its edge never jumps; for reduced motion and a still picture it
  // stands still. Where the level allows (quality.mistFrames) and mist is in view, a few frames a
  // second keep it drifting; elsewhere it drifts only in frames drawn for something else.
  let mistTimer = 0;
  /**
   * Work done ahead, in slices of a few milliseconds between frames: the building ground's layout
   * samples the ground of the rooms its search may try next (art/ark.ts `warmSiteGround`), so that the
   * layout made when the trees near the site are felled finds it known; and the lines of the stretches
   * the family is likely to walk next are sought (rt-poses.ts `warm`), so that a view seldom seeks one.
   */
  let warmTimer = 0;
  /** The last view of the game in real time, for the lines sought ahead. */
  let rtViewNow: RtView | null = null;
  const warmSite = (): void => {
    warmTimer = 0;
    if (disposed) return;
    const start = performance.now();
    const siteDone = warmSiteGround(map, WARM_SLICE_MS);
    const left = WARM_SLICE_MS - (performance.now() - start);
    const waysDone = rtViewNow === null || (left > 0 && poses.warm(rtViewNow, left));
    if (!siteDone || !waysDone) warmTimer = window.setTimeout(warmSite, WARM_EVERY_MS);
  };
  let mistInView = false;
  let mistPoints: Vector3[] = [];
  /** How often the mist's points were laid (rtStats). */
  let mistBuilds = 0;
  const mistSphere = new Sphere(new Vector3(), 1);
  const findMist = (): void => {
    mistInView = mistPoints.some((p) => viewFrustum.intersectsSphere(mistSphere.set(p, 1.1)));
  };
  const mistWanted = (): boolean => quality.mistFrames && mistInView && !reduced() && document.visibilityState === 'visible' && planningAmount() < 1;
  const mistFrame = (): void => {
    mistTimer = 0;
    if (disposed || !mistWanted()) return;
    invalidate();
    mistTimer = window.setTimeout(mistFrame, MIST_MS);
  };
  const startMist = (): void => {
    if (!disposed && !mistTimer && mistWanted()) mistTimer = window.setTimeout(mistFrame, MIST_MS);
  };
  const onMotion = (): void => {
    startShimmer();
    startMist();
    invalidate();
  };
  motionQuery.addEventListener('change', onMotion);
  document.addEventListener('visibilitychange', onMotion);

  /**
   * Fits the sun's shadow box to the land in view: the ground under the view's corners and edges
   * (no further than the haze lets one see shadows), lifted by the tallest things that stand, as seen
   * from the sun. With a low sun a square box round the view's middle would reach across the whole
   * map along the sun's direction and draw every tree on it into the shadow map.
   */
  const sunProbe = new OrthographicCamera();
  sunUp(0, sunProbe.up);
  sun.shadow.camera.up.copy(sunProbe.up);
  const corner = new Vector3();
  /** Where the sun's light comes from as drawn (data-sun). */
  const sunSeen = new Vector3();
  /**
   * Sets the sun where it shines from (art/light.ts), over the point the view looks at, at every level:
   * without it the light keeps three.js's default and shines straight down, as it did at the low
   * level (no shadow map, so no fitShadow) until step 13b.
   */
  function placeSun(): Vector3 {
    const tgt = rig.target(driver.state);
    sun.target.position.copy(tgt);
    sun.position.copy(tgt).addScaledVector(SUN_DIR, SUN_DISTANCE);
    sun.target.updateMatrixWorld();
    return tgt;
  }
  function fitShadow(zoom: number, tgt: Vector3): void {
    sunUp(driver.yaw, sunProbe.up);
    sun.shadow.camera.up.copy(sunProbe.up);
    sunProbe.position.copy(sun.position);
    sunProbe.lookAt(tgt);
    sunProbe.updateMatrixWorld(true);
    const far = driver.state.dist * 2.2;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const [fx, fy] of SHADOW_PROBES) {
      const hit = rig.onPlane(driver.state, fx * width, fy * height, tgt.y);
      if (hit) {
        const dx = hit.x - tgt.x;
        const dz = hit.z - tgt.z;
        const d = Math.hypot(dx, dz);
        if (d > far) hit.set(tgt.x + (dx / d) * far, tgt.y, tgt.z + (dz / d) * far);
      } else continue;
      for (const lift of [-0.3, 0.9]) {
        corner.set(hit.x, hit.y + lift, hit.z).applyMatrix4(sunProbe.matrixWorldInverse);
        x0 = Math.min(x0, corner.x);
        x1 = Math.max(x1, corner.x);
        y0 = Math.min(y0, corner.y);
        y1 = Math.max(y1, corner.y);
        z0 = Math.min(z0, -corner.z);
        z1 = Math.max(z1, -corner.z);
      }
    }
    if (!Number.isFinite(x0)) return;
    const c = sun.shadow.camera;
    const pad = 0.15;
    c.left = x0 - pad;
    c.right = x1 + pad;
    c.bottom = y0 - pad;
    c.top = y1 + pad;
    // Hills a few hexes upwind still throw their shadows in.
    c.near = Math.max(0.5, z0 - 3);
    c.far = z1 + 0.5;
    c.updateProjectionMatrix();
    // Softness and bias follow the texel's size on the land (lighting.ts shadowTuning).
    const texel = Math.max(c.right - c.left, c.top - c.bottom) / Math.max(1, sun.shadow.mapSize.x);
    const tuned = shadowTuning(texel, zoom, c.far - c.near);
    sun.shadow.radius = tuned.radius;
    sun.shadow.normalBias = tuned.normalBias;
    sun.shadow.bias = tuned.bias;
    container.dataset['shadowTexel'] = texel.toFixed(5);
  }

  let last = performance.now();
  function frame(now: number): void {
    pending = false;
    if (disposed) return;
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    let moving = driver.step(dt, now);
    const cam = driver.state;
    if (marks.step(dt, reduced())) moving = true;
    if (groundMarks.step(dt, reduced())) moving = true;
    // The lights change by a fade (never a step), also for reduced motion: a change of light is not movement.
    if (lights.step(dt)) moving = true;
    if (exposure.step(dt)) moving = true;
    if (groundDetail.step(dt)) moving = true;
    // A change of the mist and the washes eases in (overlay.ts); the mist's clock runs while motion is allowed.
    if (overlay.step(dt, reduced())) moving = true;
    if (!reduced()) shared.uMistTime.value += dt;
    shared.uGOn.value = groundDetail.value;
    shared.uGNormalOn.value = groundDetail.value;
    applyLights();
    // A hull that changed is taken on as the view moves, never by itself (arkToPlanning).
    if (pendingHull !== undefined && `${cam.x.toFixed(4)},${cam.z.toFixed(4)},${cam.dist.toFixed(4)},${driver.yaw.toFixed(5)}` !== lastCam) takeHull();
    rig.place(cam);
    findWater();
    findMist();
    const zoom = rig.zoomOf(cam.dist);
    const plan = planningAmount();
    planning.setAmount(plan);
    marks.setPlanning(plan);
    groundMarks.setPlanning(plan);
    groundMarks.setCamera(driver.yaw, rig.pxPerUnit(cam.dist));
    reportMarks();
    ground.visible = plan < 1;
    // Haze with distance, measured from where the camera is.
    if (scene.fog instanceof Fog) {
      scene.fog.near = cam.dist * 0.9;
      scene.fog.far = cam.dist * 3.4;
    }
    // The sun over the view at every level; its shadow covers what is in view: sharp close up, still whole far out.
    const sunOver = placeSun();
    if (sun.castShadow) fitShadow(zoom, sunOver);
    const sunFrom = sunSeen.copy(sun.position).sub(sun.target.position).normalize();
    const sunKey = `${sunFrom.x.toFixed(2)},${sunFrom.y.toFixed(2)},${sunFrom.z.toFixed(2)}`;
    if (container.dataset['sun'] !== sunKey) container.dataset['sun'] = sunKey;
    // Trees in full detail over the view, the low-detail ones only far out: beyond the view's reach
    // (in the haze) and at the far zooms, where a tree is a few pixels.
    objectsRef.current.setNear(cam.x, cam.z, zoom < FAR_TREES_FROM ? Math.max(1.2, cam.dist * 1.8) : -1);
    objectsRef.current.setShadowDetail(zoom < SMALL_SHADOWS_UNTIL);
    // The grass tufts shrink into the ground over a band of zoom (objects.ts grassFade): a uniform that follows the zoom, no frame of its own.
    objectsRef.current.setGrassFade(grassFade(zoom));
    // The stumps give way to square blocks where their cut faces get too small on this screen (objects.ts STUMP_FADE): from the zoom alone, too.
    objectsRef.current.setStumpFade(rig.pxPerUnit(cam.dist));
    // The family: posed and, where motion is allowed and the map is in view, moving.
    figures.setStill(reduced() || !figuresMove);
    figures.setNear(cam.x, cam.z, zoom < FAR_TREES_FROM ? Math.max(1.2, cam.dist * 1.8) : -1);
    // The ark: full detail for the bays round the view, low beyond, the far stand-ins far out.
    ark.setFocus(cam.x, cam.z, zoom, quality.name === 'high' ? Math.max(0.8, cam.dist * 1.2) : Math.max(0.5, cam.dist * 0.35));
    // A piece of the ark set while the player watches comes up in place (at once for reduced motion).
    ark.setStill(reduced());
    if (ark.step(dt)) moving = true;
    const allowMotion = !reduced() && document.visibilityState === 'visible' && plan < 1 && width > 1 && height > 1;
    const figuresMoving = figures.tick(dt, rig.camera, allowMotion);
    // The game in real time: the eight move on between the ticks, the Nephilim keep their distance
    // from where the eight are drawn, and both are drawn where they are now.
    let drivenMoving = false;
    if (rtMode) {
      motion.setReduced(reduced() || !figuresMove);
      nephilim.setReduced(reduced() || !figuresMove);
      if (motion.advance(dt)) moving = true;
      followMark();
      const fam = motion.drawn();
      if (nephilim.advance(dt, fam)) moving = true;
      // What each pulls follows the figure as drawn, and a figure pulls only while it holds a rope (step 25c).
      timber.advance(dt, fam, (key, length, step) => motion.behind(key, length, step), reduced() || !figuresMove);
      if (timber.busy) moving = true;
      const list: Driven[] = fam.map((d) => ({ key: d.key, body: `figure_${d.key}`, x: d.x, y: d.y, rotation: d.rotation, move: timber.moveOf(d), rate: d.rate, calm: d.calm, alpha: d.alpha, phase: d.phase }));
      for (const d of nephilim.drawn()) list.push({ key: d.key, body: d.body, x: d.x, y: d.y, rotation: d.rotation, move: d.move, rate: d.rate, calm: false, alpha: d.alpha, phase: d.phase });
      drivenMoving = figures.setDriven(list, dt, rig.camera, allowMotion);
      loadsNow().frame(timber.shown(), figures, rig.pxPerUnit(cam.dist));
    }
    herds.setStill(reduced() || !figuresMove);
    herds.setNear(cam.x, cam.z, zoom < FAR_TREES_FROM ? Math.max(1.2, cam.dist * 1.8) : -1);
    const herdsMoving = herds.tick(dt, rig.camera, allowMotion);
    container.dataset['herdsMoving'] = String(herds.moving);
    const animating = figuresMoving || herdsMoving || drivenMoving;
    terrain.setFocus(cam.x, cam.z, zoom);
    if (still && queue.busy) queue.flush();
    renderer.render(scene, rig.camera);
    frames++;
    container.dataset['frames'] = String(frames);
    container.dataset['mapReady'] = '1';
    container.dataset['stumps'] = objectsRef.current.stumpsShown;
    const yaw = driver.yaw;
    const key = `${cam.x.toFixed(4)},${cam.z.toFixed(4)},${cam.dist.toFixed(4)},${yaw.toFixed(5)}`;
    const arkNow = ark.stats();
    container.dataset['ark'] = String(arkNow.triangles);
    container.dataset['arkDetail'] = arkNow.triangles === 0 ? '' : arkNow.far ? 'far' : arkNow.nearBays > 0 ? 'near' : 'low';
    if (key !== lastCam) {
      lastCam = key;
      container.dataset['zoom'] = zoom.toFixed(3);
      // In tenths of a degree, a yaw a hair short of a whole turn reads as north (0.0), not 360.0.
      container.dataset['yaw'] = ((Math.round(MathUtils.radToDeg(yaw) * 10) % 3600) / 10).toFixed(1);
      container.dataset['centreHex'] = String(pickAt(width / 2, height / 2));
      const info = { x: cam.x, z: cam.z, zoom, planning: plan, yaw, north: facesNorth(yaw) };
      for (const fn of moved) fn(info);
    }
    if (moving) invalidate();
    else {
      startShimmer();
      startMist();
      if (animating) nextFigureFrame();
    }
  }

  // The figures' frames: only while one in view moves, at most FIGURE_FPS a second (fewer at the low level).
  let figureTimer = 0;
  const nextFigureFrame = (): void => {
    if (figureTimer || disposed) return;
    figureTimer = window.setTimeout(() => {
      figureTimer = 0;
      invalidate();
    }, 1000 / (quality.name === 'low' ? FIGURE_FPS_LOW : FIGURE_FPS));
  };

  const ro = new ResizeObserver(() => resize());
  ro.observe(container);
  container.dataset['quality'] = quality.name;
  container.dataset['selected'] = '';

  // The model set, its textures and the sky replace the stand-ins once loaded (the stand-ins show meanwhile).
  const objectsRef = { current: objects };
  const loadedTextures: { dispose(): void }[] = [];
  /** The sky's picture has arrived: it lights the shadows and is mirrored in water and tar (fading in, lighting.ts); the sun stays the one light that casts. */
  const useSky = (env: Texture): void => {
    if (disposed || skyPicture) return;
    skyPicture = env;
    scene.environment = env;
    (river.material as MeshStandardMaterial).envMap = env;
    loadedTextures.push(env);
    applyLights();
    settleLights();
  };
  let skyLoading: Promise<unknown> | null = null;
  let skyCatalog: Awaited<ReturnType<typeof loadCatalog>> = null;
  /** Loads the sky's picture once, for a level that uses it. */
  const fetchSky = (): void => {
    if (skyPicture || skyLoading || !skyCatalog) return;
    const catalog = skyCatalog;
    skyLoading = loadSky(catalog, renderer)
      .then((env) => {
        if (env) useSky(env);
      })
      .catch(() => undefined);
  };
  let assetBytes = 0;
  const loadAssets = async (): Promise<void> => {
    const catalog = await loadCatalog();
    if (!catalog || disposed) return;
    skyCatalog = catalog;
    const q = quality;
    const store = new TextureStore(catalog, q.name === 'high', Math.min(8, renderer.capabilities.getMaxAnisotropy()));
    loadedTextures.push(store);
    const herdsDone = herds.load(catalog).then(() => {
      if (lastGround) herds.update(lastGround);
      container.dataset['herds'] = String(herds.count);
      invalidate();
    });
    const figuresDone = figures.load(catalog).then(() => {
      if (lastView) figures.update(lastView, lastPlan);
      const speeds = figures.walkSpeeds;
      if (speeds) {
        motion.setClipSpeeds(speeds);
        nephilim.setClipSpeed(speeds['walk_heavy'] ?? 0);
      }
      container.dataset['figures'] = String(rtMode ? motion.count : figures.count);
      container.dataset['dragMs'] = figures.dragMs.toFixed(2);
      invalidate();
    });
    const arkDone = ark.load(catalog, store, (m, mean) => patchObject(m, `file-${m.name}`, 0, mean)).then(() => {
      // The kit built the newest ark it was given (a setArk after the last view included); the gear follows the last view.
      if (lastView) ark.updateGear(lastView, lastPlan);
      // The hull as it stands, at once: this is the page opening, not the view moving by itself.
      arkToPlanning();
      takeHull();
      invalidate();
    });
    const skyPromise = q.name === 'low' ? Promise.resolve(null) : loadSky(catalog, renderer);
    skyLoading = skyPromise;
    const [models, layers, skyEnv] = await Promise.all([
      loadModels(catalog, store, (m, mean) => {
        // The conifers' crowns and bark take more of the sky's light (shaders.ts TEVAH_FOLIAGE, lighting.ts FOLIAGE_SKY); the ground's plant cards do not.
        // The bark takes it in the needles' tone, as light that came through them (shaders.ts TEVAH_FOLIAGE_UNDER).
        const crown = m.name === 'needles' || m.name === 'needle_card' || m.name === 'cypress_card';
        patchObject(m, `file-${m.name}`, m.name === 'needles' || m.name.endsWith('_card') ? 0.25 : 0, mean, false, crown ? 'crown' : m.name === 'bark_conifer' ? 'under' : null);
      }),
      q.name === 'low' ? Promise.resolve(null) : groundLayers(catalog, q.name === 'high' ? 1024 : 512),
      skyPromise,
    ]);
    if (disposed) return;
    if (layers) {
      shared.uGLayers.value = layers.colour;
      shared.uGNormals.value = layers.normal;
      // The photo detail comes in by a fade too (it changes how light or dark the ground reads).
      groundDetail.to(1, still);
      invalidate();
      loadedTextures.push(layers.colour, layers.normal);
      assetBytes += layers.bytes;
    }
    if (skyEnv) useSky(skyEnv);
    if (models.loaded.length > 0) {
      library.useFiles(models.loaded, models.materials);
      // The dragged log is the piles' log of the model set (rt-loads-draw.ts `logFrom`), once there is a layer for it.
      if (loadsLayer) {
        loadsLayer.useLog(library, MEMBERS);
        container.dataset['loadsBuilt'] = String(loadsLayer.counts.builds);
      }
      objectsRef.current.dispose();
      ground.remove(objectsRef.current.group);
      const fresh = new ObjectLayer(map, library, heights, quality);
      fresh.buildStatic();
      if (lastGround) fresh.update(lastGround, prevLooks);
      ground.add(fresh.group);
      objectsRef.current = fresh;
    }
    await figuresDone.catch(() => undefined);
    await herdsDone.catch(() => undefined);
    await arkDone.catch(() => undefined);
    invalidate();
  };
  /**
   * One draw of everything in the scene, in a quiet moment once the models are in and the ground is painted (step 26k, round 2). The
   * renderer leaves out what lies outside the view, and a thing's first draw costs the GPU far more than the next ones: the first turn
   * of the view, which brings the land round the view into it at once, stalled for one to two seconds on the slow phone, and opening at
   * another yaw did not. Drawn with nothing left out and drawn again at once as it is, in one task: the screen only ever shows the
   * second picture, and no frame is counted.
   *
   * Step 36: a quiet moment is waited for at most DRAW_ALL_QUIET_MS once the models are in and the ground is painted, then it is drawn
   * anyway. In a game under way with motion on the map never holds still (figures at work, herds, the water's shimmer), so the draw
   * never ran: the stall it prevents was not prevented, and the title (which stands until the map shows whole, step 33, `data-drawn-all`)
   * waited its whole limit of 20 s on every "Continue". Drawn while things move it costs the same once, in a timer's task between frames.
   */
  let drawAllTimer = 0;
  let drawnAll = false;
  /** When the models were in and the ground painted (performance.now()), first seen by a try; null until then. */
  let drawAllReadySince: number | null = null;
  const drawAllSoon = (): void => {
    if (drawAllTimer || drawnAll || disposed) return;
    drawAllTimer = window.setTimeout(() => {
      drawAllTimer = 0;
      if (disposed || drawnAll) return;
      // Never before the ground is painted (the models are in: this is first asked once they are).
      if (!terrain.refined) {
        drawAllSoon();
        return;
      }
      drawAllReadySince ??= performance.now();
      // Not while anything moves, for a short while: then try again a little later; past the bound, now.
      if ((pending || driver.busy) && performance.now() - drawAllReadySince < DRAW_ALL_QUIET_MS) {
        drawAllSoon();
        return;
      }
      drawnAll = true;
      const culled: Object3D[] = [];
      scene.traverse((o) => {
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
      renderer.render(scene, rig.camera);
      for (const o of culled) o.frustumCulled = true;
      renderer.render(scene, rig.camera);
      container.dataset['drawnAll'] = '1';
    }, 400);
  };
  const assetsDone = (options.assets === false ? Promise.resolve() : loadAssets()).catch(() => undefined).then(() => {
    container.dataset['assets'] = '1';
    invalidate();
    drawAllSoon();
  });
  void assetsDone;

  if (still) queue.flush();

  // ----- The interface -----
  let lastView: PlayerView | null = null;
  /** The ground of the last view of either engine (the turn-based view is one too). */
  let lastGround: GroundView | null = null;
  // ----- The game in real time (step 25b) -----
  const sync = new RtSync(map);
  const poses = new RtPoses(map);
  const motion = new FamilyMotion(poses.motionGround);
  figures.setLift(poses.lift);
  const timber = new TimberLoads(poses.motionGround);
  // The trunks the map draws at the quality level in use, which what is pulled keeps off (rt-trunks.ts),
  // read with the trees; made at the first view of the game in real time, never on a map without one.
  let trunks: Trunks | null = null;
  const nephilim = new NephilimMotion(map);
  /** Whether the map is fed by the engine in ticks (setRtView): the eight and the Nephilim are then placed every frame. */
  let rtMode = false;
  /** The member whose figure the selected member's diamond follows (followMemberMark), and where it was put last (scene units). */
  let markFollows: string | null = null;
  let markFollowAt: { x: number; z: number } | null = null;
  /** Puts the followed member's diamond at the feet of the figure as it is drawn now (nothing where it did not move). */
  const followMark = (): void => {
    if (!markFollows) return;
    const d = motion.drawn().find((m) => m.key === markFollows);
    const at = d ? { x: d.x, z: d.y } : null;
    if (at === null ? markFollowAt === null : markFollowAt !== null && at.x === markFollowAt.x && at.z === markFollowAt.z) return;
    markFollowAt = at;
    groundMarks.setMember(at);
  };
  let rtTime: MotionTime = { running: false, speed: 1 };
  let rtLastTick = -1;
  let rtStandNext = false;
  let rtArkChanged = 0;
  let rtLastMs = 0;
  let rtMostMs = 0;
  const rtSlow: RtSlow[] = [];
  let rtStage: string | null | undefined;
  const rtParts: Record<RtPart, number> = { keys: 0, ground: 0, land: 0, fields: 0, cover: 0, people: 0, ark: 0, eight: 0 };
  const busyNow = { hew: [] as boolean[], boil: [] as boolean[] };
  const busyLast = { hew: [] as boolean[], boil: [] as boolean[] };
  /** The orders of the season's plan the map shows (setPlan), only their tasks and hexes. */
  let lastPlan: PlannedOrders | null = null;
  /** What the family is shown doing (setPhase), for the report of what is in view. */
  let phase: Phase = 'auto';
  /** The things the report looks for, made once per view, plan and phase, on the first report that needs them. */
  let sights: { view: PlayerView | null; plan: PlannedOrders | null; phase: Phase; sights: Sights } | null = null;
  const fieldLooks = (view: GroundView): Map<number, FieldLook> => {
    const out = new Map<number, FieldLook>();
    const season = view.season;
    const seasonal: FieldLook = season === 'sowing' ? 'sown' : season === 'growing' ? 'growing' : season === 'harvest' ? 'ripe' : 'bare';
    for (const f of view.fields) {
      // The household's fields show their own crop; a settlement's fields follow the year, worked by its people.
      out.set(f.hex, f.household ? (f.sown > 0 ? seasonal : 'bare') : seasonal);
    }
    return out;
  };

  /** The planning view's ark: its outline and how much of it is built. */
  const arkToPlanning = (): void => {
    const plan = ark.current;
    const arkBox = plan ? { x0: plan.shape.west, x1: plan.shape.east, z0: plan.shape.rowY - plan.shape.halfWidth, z1: plan.shape.rowY + plan.shape.halfWidth, built: plan.built } : null;
    planning.setArk(arkBox);
    // The flat diamonds stand clear of that outline and of the line where its fill ends.
    groundMarks.setOutline(arkBox ? { ...arkBox, fill: arkBox.built > 0 && arkBox.built < 1 ? arkBox.x0 + (arkBox.x1 - arkBox.x0) * arkBox.built : null } : null);
    // The hull the camera keeps clear of (camera.ts hullPitch, hullFloor), as it stands. The camera never moves by itself: a hull that
    // grows (or a new design) is taken on with the next move of the view (frame), at once only while the page opens (the kit's arrival).
    pendingHull = ark.hullBox();
  };
  const takeHull = (): void => {
    if (pendingHull === undefined) return;
    if (rig.setHull(pendingHull)) invalidate();
    pendingHull = undefined;
  };
  /** The explored land and the regions: the land's shape, its pictures, the mist and the washes (both engines' views). */
  /** The mist's picture the land was last revealed with (heights.ts `reveal`: what changed since). */
  let landFields: GroundFields | null = fieldsFor(map, null);
  /** What the last `landFrom` took, by part, milliseconds (RtSlow.land). */
  const landParts: Record<string, number> = {};
  const landFrom = (view: GroundView, first: boolean): void => {
    let mark = performance.now();
    const lap = (name: string): void => {
      const now = performance.now();
      landParts[name] = now - mark;
      mark = now;
    };
    for (const k of Object.keys(landParts)) delete landParts[k];
    const before = shownNow;
    const next = (hex: number): boolean => shownHex(map, view, hex);
    const opened = map.hexes.filter((h) => before(h.index) !== next(h.index)).map((h) => h.index);
    shownNow = next;
    let reshaped = false;
    if (opened.length > 0) {
      const fieldsNow = fieldsFor(map, view);
      const plain = plainOf(fieldsNow);
      lap('fields');
      // Only within reach of the hexes that changed and of where the mist's picture changed (heights.ts).
      reshaped = heights.reveal(map, next, plain, first ? undefined : { hexes: opened, before: landFields, now: fieldsNow });
      landFields = fieldsNow;
      lap('reveal');
      if (reshaped) {
        terrain.reshape(first ? null : heights.lastWindow);
        lap('reshape');
      }
      // The water lies in its channel on the land as now shown, along the river as told (water.ts,
      // art/features.ts): laid again whenever land is told (a few thousand points, well under a millisecond).
      river.geometry.dispose();
      river.geometry = riverGeometry(map, heights);
      waterPoints = riverPoints();
      lap('river');
      terrain.setShown(next, opened);
      planning.setShown(next, opened);
      lap('shown');
    }
    // Where a zone's outline may lie follows what is shown; the marks lie on the land as it is now.
    groundMarks.refresh(zoneGround(map, view), reshaped);
    lap('marks');
    overlay.set(fieldsFor(map, view), first || reduced());
    lap('overlay');
    // The mist's points change only where a hex was opened (or hidden again on a return to an earlier year).
    if (first || opened.length > 0) {
      mistPoints = map.hexes.filter((h) => !next(h.index)).map((h) => {
        const c = hexCentre(map, h.index);
        return new Vector3(c.x, 0, c.z);
      });
      mistBuilds++;
    }
  };
  /** The fields' looks: the ground's fields, the crops and the planning view's fields. */
  const fieldsFrom = (view: GroundView): Map<number, FieldLook> => {
    const looks = fieldLooks(view);
    const changed = [...looks].filter(([hex, look]) => (prevLooks.get(hex) ?? 'bare') !== look).map(([hex]) => hex);
    prevLooks = looks;
    terrain.setFields(looks);
    crops.set(looks, exploredOf(view), quality.groundScale);
    planning.setFields(looks, changed);
    return looks;
  };
  const viewApi: MapView = {
    setView(view: PlayerView, orders?: PlannedOrders | null): void {
      // The first view is drawn as it is; later changes of the mist and the washes ease in.
      const first = lastView === null;
      lastView = view;
      lastGround = view;
      if (orders !== undefined) lastPlan = orders ? plannedOrders(orders) : null;
      // Exploration first: the land's shape and pictures, before anything is placed on it.
      landFrom(view, first);
      const looks = fieldsFrom(view);
      objectsRef.current.update(view, looks);
      figures.update(view, lastPlan);
      herds.update(view);
      container.dataset['herds'] = String(herds.count);
      ark.update(view, lastPlan);
      arkToPlanning();
      container.dataset['figures'] = String(figures.count);
      placeDemo();
      reportMarks();
      if (still) queue.flush();
      invalidate();
    },
    setRtView(view: RtView, time: RtTime): void {
      // A view that arrives after the map is gone (the play screen left) touches nothing and starts no timer.
      if (disposed) return;
      const started = performance.now();
      if (!trunks) {
        trunks = new Trunks(map, quality.treeShare);
        timber.useTrunks(trunks);
      }
      // A return to an earlier tick, more ticks than one frame runs while the game runs (a loaded game),
      // the first view and `arkStandsNext` place everyone at once.
      const reset = rtStandNext || rtLastTick < 0 || view.tick < rtLastTick || (time.running && view.tick - rtLastTick > MAX_TICKS_AT_ONCE);
      if (reset && rtLastTick >= 0) {
        sync.forget();
        // What the figures kept of the last world (where a walk off a line began, each member's last point) goes with it.
        poses.forget();
        timber.forget();
      }
      rtLastTick = view.tick;
      rtStandNext = false;
      rtTime = { running: time.running, speed: time.speed };
      let mark = started;
      const callParts: Record<RtPart, number> = { keys: 0, ground: 0, land: 0, fields: 0, cover: 0, people: 0, ark: 0, eight: 0 };
      const part = (name: RtPart): void => {
        const now = performance.now();
        callParts[name] = now - mark;
        rtParts[name] = Math.max(rtParts[name], now - mark);
        mark = now;
      };
      const due = sync.next(view);
      const ground = sync.ground as GroundView;
      part('keys');
      // The land first: it tells the fields' plots which land is shown (art/plots.ts showPlots), which the figures' places and ways read.
      if (due.mist || due.washes) landFrom(ground, due.first);
      part('land');
      if (due.ground) {
        lastGround = ground;
        // What a figure walks round changed (the hull rose, the gear moved, land opened): the lines there are sought again.
        if (poses.setGround(ground)) motion.reroute((path) => poses.pathChanged(path));
      }
      part('ground');
      if (due.fields) fieldsFrom(ground);
      part('fields');
      if (due.cover) {
        objectsRef.current.update(ground, prevLooks);
        trunks.setView(ground);
        container.dataset['trunkStands'] = String(trunks.counts.stands);
      }
      part('cover');
      if (due.mist) {
        herds.update(ground);
        container.dataset['herds'] = String(herds.count);
        figures.setVillagers(ground);
      }
      if (due.mist || due.washes) nephilim.setRegions({ regions: view.regions, shown: shownAtFor(map, ground) });
      part('people');
      if (due.ark) {
        if (ark.grow(arkInputOf(view))) rtArkChanged++;
        arkToPlanning();
      }
      // The gear at the building ground follows who works there.
      const busy = poses.busy(view, busyNow);
      if (due.site || busy.hew.some((b, i) => b !== busyLast.hew[i]) || busy.boil.some((b, i) => b !== busyLast.boil[i])) {
        busyLast.hew = [...busy.hew];
        busyLast.boil = [...busy.boil];
        ark.setGear(ground, busy);
      }
      part('ark');
      // Between views, work is done ahead: the building ground's rooms, the lines of the ways.
      rtViewNow = view;
      if (!warmTimer && !disposed) warmTimer = window.setTimeout(warmSite, WARM_EVERY_MS);
      // The eight.
      rtMode = true;
      loadsNow();
      motion.setReduced(reduced() || !figuresMove);
      motion.setTargets(poses.targets(view), rtTime, reset);
      timber.setView(view, reset);
      nephilim.setTime(rtTime);
      nephilim.setReduced(reduced() || !figuresMove);
      container.dataset['figures'] = String(motion.count);
      part('eight');
      rtLastMs = performance.now() - started;
      rtMostMs = Math.max(rtMostMs, rtLastMs);
      const stageNow = view.currentStage;
      if (rtLastMs > RT_SLOW_MS) {
        const flags: string[] = (Object.keys(due) as (keyof typeof due)[]).filter((k) => due[k] === true);
        if (stageNow !== rtStage) flags.push('stage');
        rtSlow.push({ tick: view.tick, ms: rtLastMs, due: flags, parts: callParts, ...(due.mist || due.washes ? { land: { ...landParts } } : {}) });
        if (rtSlow.length > 200) rtSlow.shift();
      }
      rtStage = stageNow;
      if (still) queue.flush();
      invalidate();
    },
    rtFigures(): readonly RtFigure[] {
      if (disposed) return [];
      const out: RtFigure[] = [];
      for (const d of motion.drawn()) {
        const p = mmOfScene(d.x, d.y);
        out.push({ key: d.key, body: `figure_${d.key}`, x: p.x, y: p.y, rotation: d.rotation, move: d.move, calm: d.calm, alpha: d.alpha });
      }
      for (const d of nephilim.drawn()) {
        const p = mmOfScene(d.x, d.y);
        out.push({ key: d.key, body: d.body, x: p.x, y: p.y, rotation: d.rotation, move: d.move, calm: !rtTime.running, alpha: d.alpha });
      }
      return out;
    },
    rtLoads(): readonly RtLoad[] {
      if (disposed) return [];
      return timber.shown().map((t: TowShown) => {
        const f = mmOfScene(t.fx, t.fy);
        const b = mmOfScene(t.bx, t.by);
        return { key: t.key, prop: t.prop, alpha: t.alpha, laden: t.laden, front: f, back: b, pulling: t.pulling };
      });
    },
    rtStats(restart = false): RtStats {
      const stats: RtStats = { ...sync.counts, places: poses.counts.tables, gear: ark.gearBuilds, arkChanged: rtArkChanged, villagerBuilds: figures.villagerBuilds, mistBuilds, parts: { ...rtParts }, slow: [...rtSlow], painter: JSON.parse(JSON.stringify(queue.counts)) as RtStats['painter'], placedAtOnce: { ...motion.placed }, nephilim: { ...nephilim.counts }, lastMs: rtLastMs, mostMs: rtMostMs, timers: [soonTimer, shimmerTimer, mistTimer, warmTimer, figureTimer].filter((t) => t !== 0).length };
      if (restart) {
        rtMostMs = 0;
        rtSlow.length = 0;
        for (const k of Object.keys(rtParts) as RtPart[]) rtParts[k] = 0;
      }
      return stats;
    },
    setArk(input: ArkInput): void {
      if (disposed) return;
      // A frame only when a piece changed, or the planning view shows how much is built.
      const changed = ark.grow(input);
      arkToPlanning();
      if (changed || planningAmount() > 0) invalidate();
    },
    arkStandsNext(): void {
      if (disposed) return;
      ark.standNext();
      // The game in real time: the figures of the next view stand at once too (a loaded game, a new campaign, a return).
      rtStandNext = true;
    },
    setPlan(orders: PlannedOrders | null): void {
      lastPlan = orders ? plannedOrders(orders) : null;
      if (!lastView) return;
      // Only the family and the work's stations follow the plan: the figures whose place changed are
      // moved, a station is set up or cleared away; nothing else is rebuilt.
      figures.update(lastView, lastPlan);
      ark.updateGear(lastView, lastPlan);
      container.dataset['figures'] = String(figures.count);
      placeDemo();
      invalidate();
    },
    setSelection(hex: number | null): void {
      const h = hex !== null && hex >= 0 && hex < map.hexes.length ? hex : -1;
      marks.select(h);
      if (reduced()) marks.step(1, true);
      container.dataset['selected'] = h >= 0 ? String(h) : '';
      invalidate();
    },
    setPath(hexes: readonly number[] | null): void {
      marks.setPath(hexes ? hexes.filter((h) => h >= 0 && h < map.hexes.length) : null);
      invalidate();
    },
    setMemberMark(point: MmPoint | null): void {
      if (disposed) return;
      markFollows = null;
      markFollowAt = null;
      const p = validMm(point);
      marksGiven.member = p;
      groundMarks.setMember(p ? sceneOfMm(p) : null);
      if (reduced()) groundMarks.step(1, true);
      reportMarks();
      invalidate();
    },
    setZoneMark(zone: ZoneMark | null): void {
      if (disposed) return;
      const c = zone ? validMm(zone.centre) : null;
      const z = c && zone && Number.isFinite(zone.reachMm) && zone.reachMm > 0 ? { centre: c, reachMm: zone.reachMm } : null;
      marksGiven.zone = z;
      groundMarks.setZone(z ? { centre: sceneOfMm(z.centre), reach: unitsOfMm(z.reachMm), seed: zoneSeed(z.centre.x, z.centre.y) } : null);
      if (reduced()) groundMarks.step(1, true);
      reportMarks();
      invalidate();
    },
    setAimMark(point: MmPoint | null): void {
      if (disposed) return;
      const p = validMm(point);
      marksGiven.aim = p;
      groundMarks.setAim(p ? sceneOfMm(p) : null);
      if (reduced()) groundMarks.step(1, true);
      reportMarks();
      invalidate();
    },
    followMemberMark(key: string | null): void {
      if (disposed || key === markFollows) return;
      markFollows = key;
      markFollowAt = null;
      if (key === null) groundMarks.setMember(null);
      else followMark();
      if (reduced()) groundMarks.step(1, true);
      invalidate();
    },
    marksNow() {
      const member = markFollows ? (markFollowAt ? mmOfScene(markFollowAt.x, markFollowAt.z) : null) : marksGiven.member;
      const wash = groundMarks.washReading;
      return { member, follows: markFollows, zone: marksGiven.zone, aim: marksGiven.aim, zoneWash: wash.points, washLevel: wash.level, ...readMarks(groundMarks.state) };
    },
    figureAt(x: number, y: number, touch: boolean): string | null {
      if (disposed || !rtMode || planningAmount() >= 1) return null;
      rig.place(driver.state);
      const eye = rig.camera.position;
      const seen: ScreenFigure[] = [];
      const add = (key: string, sx: number, sz: number, tall: number, half: number): void => {
        const feet = new Vector3(sx, heights.at(sx, sz), sz);
        const a = rig.project(feet);
        const b = rig.project(new Vector3(sx, feet.y + tall * FIGURE_M, sz));
        if (!a.inFront || !b.inFront) return;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        seen.push({ key, feet: a, head: b, halfWidth: (length * half) / tall, depth: eye.distanceTo(feet) });
      };
      for (const d of motion.drawn()) if (d.alpha > 0.5) add(d.key, d.x, d.y, MEMBER_TALL_M, MEMBER_HALF_M);
      for (const d of nephilim.drawn()) if (d.alpha > 0.5) add(d.key, d.x, d.y, NEPHILIM_TALL_M, NEPHILIM_HALF_M);
      return figureNearest(seen, x, y, touch ? TOUCH_SLOP_PX : MOUSE_SLOP_PX);
    },
    pickPoint(clientX: number, clientY: number): GroundPick | null {
      if (disposed) return null;
      const r = glCanvas.getBoundingClientRect();
      return groundAt(clientX - r.left, clientY - r.top);
    },
    screenOfPoint(point: MmPoint): { x: number; y: number; visible: boolean } | null {
      if (disposed) return null;
      const p = validMm(point);
      if (!p) return null;
      const c = sceneOfMm(p);
      const y = planningAmount() >= 1 ? 0 : heights.at(c.x, c.z);
      rig.place(driver.state);
      const s = rig.project(new Vector3(c.x, y, c.z));
      return { x: s.x, y: s.y, visible: s.inFront && s.x >= 0 && s.y >= 0 && s.x <= width && s.y <= height };
    },
    moveTo(hex: number, opts?: { zoom?: number; instant?: boolean }): void {
      if (hex < 0 || hex >= map.hexes.length) return;
      opening.release();
      const c = hexCentre(map, hex);
      // The view keeps facing the way the player turned it.
      driver.glide({ x: c.x, z: c.z, dist: opts?.zoom !== undefined ? rig.distAt(opts.zoom, driver.yaw) : driver.state.dist, yaw: driver.yaw }, opts?.instant === true || reduced());
      invalidate();
    },
    holdCamera(): () => void {
      const stood = { ...driver.state };
      return () => {
        driver.jump(stood);
        invalidate();
      };
    },
    holdTurn(held: boolean): void {
      if (held === turnHeld) return;
      turnHeld = held;
      // A turn held by a key stops with the cover (no key-up may reach the map under it); nothing else moves.
      if (held && driver.busy) {
        driver.spin(0, performance.now());
        invalidate();
      }
    },
    get yaw(): number {
      return driver.yaw;
    },
    get facingNorth(): boolean {
      return facesNorth(driver.yaw);
    },
    turnNorth(opts?: { instant?: boolean }): void {
      opening.release();
      driver.turnTo(0, opts?.instant === true || reduced());
      invalidate();
    },
    screenOf(hex: number): { x: number; y: number; visible: boolean } | null {
      if (hex < 0 || hex >= map.hexes.length) return null;
      const c = hexCentre(map, hex);
      const plan = planningAmount();
      const y = plan >= 1 ? 0 : heights.at(c.x, c.z);
      rig.place(driver.state);
      const p = rig.project(new Vector3(c.x, y, c.z));
      return { x: p.x, y: p.y, visible: p.inFront && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height };
    },
    sceneInView(): SceneReport {
      // The game in real time: the ground of its last view, and the work of the eight where they are drawn at a place.
      if (rtMode && lastGround && rtViewNow) {
        const doing = new Map(rtViewNow.members.map((m) => [m.id as string, m.doing]));
        const work = motion.drawn().flatMap((d) => {
          const picture = DOING_PICTURES[doing.get(d.key) ?? 'idle'];
          return picture.way || picture.place.kind !== 'work' || d.calm ? [] : [{ x: d.x, z: d.y, show: picture.place.show }];
        });
        return sceneReport({
          map,
          view: lastGround,
          rig,
          cam: driver.state,
          heightAt: heightAtPoint,
          sights: rtSightsOf(map, lastGround, work),
          drawn: { figures: motion.count > 0, herds: herds.count > 0, smithy: library.fromFile('smithy'), stalls: library.fromFile('stall') },
        });
      }
      if (!sights || sights.view !== lastView || sights.plan !== lastPlan || sights.phase !== phase) sights = { view: lastView, plan: lastPlan, phase, sights: sightsOf(map, lastView, phase, lastPlan) };
      return sceneReport({
        map,
        view: lastView,
        rig,
        cam: driver.state,
        heightAt: heightAtPoint,
        sights: sights.sights,
        drawn: { figures: figures.count > 0, herds: herds.count > 0, smithy: library.fromFile('smithy'), stalls: library.fromFile('stall') },
      });
    },
    setQuality(name: QualityName): void {
      if (!isQualityName(name) || name === quality.name) return;

      quality = QUALITIES[name];
      container.dataset['quality'] = name;
      applyShadow();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatioCap));
      renderer.setSize(width, height, false);
        terrain.setQuality(quality);
      figures.setQuality(quality);
      loadsLayer?.setQuality(quality);
      trunks?.setShare(quality.treeShare);
      herds.setQuality(quality);
      ark.setQuality(quality);
      objectsRef.current.setQuality(quality, lastGround);
      if (lastGround) crops.set(prevLooks, exploredOf(lastGround), quality.groundScale);
      // The light a fresh start at this level has, by a fade; a level that uses the sky loads it first.
      settleLights();
      if (quality.name !== 'low') fetchSky();

      startShimmer();
      startMist();
      invalidate();
    },
    probeField(x: number, z: number) {
      return overlay.probe(x, z);
    },
    screenOfScene(x: number, z: number): { x: number; y: number; visible: boolean } {
      const plan = planningAmount();
      rig.place(driver.state);
      const p = rig.project(new Vector3(x, plan >= 1 ? 0 : heights.at(x, z), z));
      return { x: p.x, y: p.y, visible: p.inFront && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height };
    },
    get mistClock() {
      return { still: reduced(), time: shared.uMistTime.value };
    },
    setPhase(next: Phase): void {
      phase = next;
      figures.setPhase(next);
      placeDemo();
      invalidate();
    },
    get quality(): QualityName {
      return quality.name;
    },
    onHexTapped(fn: (hex: number) => void): () => void {
      tapped.add(fn);
      return () => tapped.delete(fn);
    },
    onTap(fn: (tap: MapTap) => void): () => void {
      if (disposed) return () => undefined;
      tappedAt.add(fn);
      // Where the page reads the map's taps itself, a finger's tap makes no click after it (input.ts); the turn-based page has none.
      input.cancelTouchClicks(true);
      return () => {
        tappedAt.delete(fn);
        input.cancelTouchClicks(tappedAt.size > 0);
      };
    },
    onGroundTapped(fn: (pick: GroundPick) => void): () => void {
      if (disposed) return () => undefined;
      groundTapped.add(fn);
      return () => groundTapped.delete(fn);
    },
    onCameraChanged(fn: (info: CameraInfo) => void): () => void {
      moved.add(fn);
      return () => moved.delete(fn);
    },
    stats(): RenderStats {
      rig.place(driver.state);
      renderer.render(scene, rig.camera);
      const info = renderer.info;
      const ts = terrain.stats();
      const os = objectsRef.current.stats();
      const shadowMB = sun.castShadow ? (quality.shadowMap * quality.shadowMap * 4) / 1e6 : 0;
      return {
        quality: quality.name,
        triangles: info.render.triangles,
        calls: info.render.calls,
        frames,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        objectInstances: os.instances,
        terrainTriangles: ts.triangles,
        textureMB: Math.round(((ts.textureBytes + overlay.bytes + planning.bytes + assetBytes) / 1e6) * 10) / 10,
        shadowMB,
        arkTriangles: ark.stats().triangles,
        arkFar: ark.stats().far,
        groundMarks: groundMarks.drawn,
        zoneWash: groundMarks.washParts.drawn,
      };
    },
    dispose(): void {
      disposed = true;
      if (shimmerTimer) window.clearTimeout(shimmerTimer);
      if (mistTimer) window.clearTimeout(mistTimer);
      if (warmTimer) window.clearTimeout(warmTimer);
      if (drawAllTimer) window.clearTimeout(drawAllTimer);
      if (figureTimer) window.clearTimeout(figureTimer);
      shimmerTimer = 0;
      mistTimer = 0;
      warmTimer = 0;
      drawAllTimer = 0;
      figureTimer = 0;
      figures.dispose();
      loadsLayer?.dispose();
      herds.dispose();
      ark.dispose();
      if (soonTimer) window.clearTimeout(soonTimer);
      soonTimer = 0;
      queue.stop();
      ro.disconnect();
      input.dispose();
      motionQuery.removeEventListener('change', onMotion);
      document.removeEventListener('visibilitychange', onMotion);
      terrain.dispose();
      objectsRef.current.dispose();
      library.dispose();
      for (const t of loadedTextures) t.dispose();
      overlay.dispose();
      planning.dispose();
      marks.dispose();
      groundMarks.dispose();
      crops.dispose();
      river.geometry.dispose();
      (river.material as { dispose(): void }).dispose();
      env.dispose();
      sun.shadow.map?.dispose();
      renderer.dispose();
      glCanvas.remove();
      heights = new HeightGrid({ x0: 0, z0: 0, x1: 0, z1: 0 }, 1);
    },
  };
  let prevLooks = new Map<number, FieldLook>();
  /** Whether the hook's zone and aim have been set (on the first view). */
  let demoPlaced = false;
  /** The member's mark as the hook last set it. */
  let demoMember: MmPoint | null = null;
  /**
   * The hook's marks (marks-demo.ts): the zone and the aim once, on the first view; the member's
   * diamond at its figure's feet whenever the view, the plan or the phase moves the family, as the
   * interface will move it with the member.
   */
  function placeDemo(): void {
    if (!marksHook || !lastView) return;
    const demo = demoMarks(map, marksHook, familyOf(map, lastView, phase, lastPlan));
    if (!demoPlaced) {
      demoPlaced = true;
      viewApi.setZoneMark(demo.zone);
      viewApi.setAimMark(demo.aim);
    }
    // Only while the member's mark is the hook's own: one set from outside (a test, a picture) stays.
    const now = marksGiven.member;
    if (now !== demoMember) return;
    if (!now || now.x !== demo.member.x || now.y !== demo.member.y) {
      viewApi.setMemberMark(demo.member);
      demoMember = marksGiven.member;
    }
  }

  invalidate();
  return viewApi;
}
