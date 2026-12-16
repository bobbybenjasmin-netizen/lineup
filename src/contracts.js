/**
 * Fixed interfaces between modules. Owned by the lead; read-only for everyone else.
 * All boxes are normalised 0..1 to the source image, origin top left.
 *
 * @typedef {{x:number,y:number,w:number,h:number}} Box
 * @typedef {HTMLCanvasElement|OffscreenCanvas} Source
 *
 * ---- src/finder/index.js ----
 * @typedef {{box:Box, label:string, reason:string, exposure:number, score:number}} Shot
 *   label: 2-4 words. reason: one short plain sentence. exposure: suggested EV, -1..1. score: 0..1.
 * @typedef {{box:Box, confidence:number, lost:boolean}} TrackResult
 * @typedef {{dx:number, dy:number, zoom:number, aligned:boolean, text:string}} Guidance
 *   The target box should end up filling the camera view. dx/dy: how far the box centre is from the
 *   view centre (positive = aim right/down). zoom: factor still needed (1 = right, 2 = zoom in 2x).
 *   text: one instruction, e.g. "Aim left", "Zoom in", "Hold it there".
 *
 * initFinder({bundleUrl, wasmBase, modelBase}) => Promise<{detectors:boolean}>
 *   Resolves with detectors:false if MediaPipe can't load; everything below must still work then.
 * findShots(source:Source, {aspect:number}) => Promise<Shot[]>
 *   1-3 distinct shots, best first. aspect = output width/height in pixels; each box has that pixel aspect.
 * createTracker(source:Source, box:Box) => {update(source:Source):TrackResult, stop():void}
 *   update is synchronous and takes under ~12 ms on a phone for a 320 px wide source.
 * getGuidance(box:Box, {wasAligned?:boolean}) => Guidance
 *   Pure. wasAligned gives hysteresis so the aligned state doesn't flicker.
 *
 * ---- src/poses/index.js ----
 * @typedef {{id:string,name:string,category:string,tip:string}} Pose
 * POSES: Pose[]      20 entries. CATEGORIES: string[]
 * renderPose(id:string, {color?:string, opacity?:number, mirror?:boolean}) => string
 *   A complete <svg> string with viewBox "0 0 300 400", transparent background, scalable.
 *
 * ---- src/film/index.js ----
 * @typedef {{
 *   look:string, strength:number,
 *   exposure:number, contrast:number, highlights:number, shadows:number, whites:number, blacks:number,
 *   fade:number, temperature:number, tint:number, saturation:number,
 *   grain:number, halation:number, glow:number, leak:number, dust:number, vignette:number,
 *   border:string, dateStamp:string
 * }} Settings
 *   exposure..saturation: -1..1 with 0 neutral, except fade 0..1. Effects and strength: 0..1.
 *   dateStamp: text to print, or '' for none.
 * LOOKS: {id:string,name:string}[]     8-10 entries; first is {id:'none',name:'Original'}
 * BORDERS: {id:string,name:string}[]   6 entries; first is {id:'none',name:'None'}
 * DEFAULT_SETTINGS: Settings
 * createEditor(canvas:HTMLCanvasElement) => Editor
 *   setImage(source:CanvasImageSource, width:number, height:number):void
 *   render(settings:Settings, {maxSize?:number}):void      sizes and draws the canvas; fast enough for sliders
 *   exportBlob(settings:Settings, {quality?:number, maxSize?:number}):Promise<Blob>   JPEG, border included
 *   destroy():void
 */
export const ASPECTS = { '3:4': 3 / 4, '4:5': 4 / 5, '1:1': 1, '9:16': 9 / 16 };
