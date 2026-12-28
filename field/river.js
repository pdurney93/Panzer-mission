import { strokes } from "./illustration.js";

// Reflect a dedicated scenery layer. Unit meshes, smoke, contacts, UI and the
// river itself never enter this layer, including when a replay is scrubbed.
export function makeRiver(v, water, { RenderTarget, ClipPlane, Vector, mesh }) {
  const uniforms = {
    illustrated: v.terrainStyle,
    mirrorMap: { value: null },
    reflecting: { value: 0 },
    clock: { value: 0 },
  };
  const mat = v.material({
    color: 0x3d4034,
    metalness: 0.02,
    roughness: 0.44,
    normalMap: v.textureLib.terrain.river.normalMap,
    envMapIntensity: 0.23,
  });
  mat.normalScale.set(0.12, 0.12);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "varying vec4 projected;varying vec2 surfaceXZ;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n projected=gl_Position;surfaceXZ=position.xz;",
      );
    shader.fragmentShader = strokes +
      "varying vec4 projected;varying vec2 surfaceXZ; uniform float reflecting,clock; uniform sampler2D mirrorMap;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
     vec2 p=surfaceXZ;
     vec2 st=projected.xy/projected.w*vec2(.5,-.5)+.5;
     vec2 a=texture2D(normalMap,p*vec2(1.72,3.47)+vec2(clock*.016,clock*.009)).xy-.5;
     vec2 b=texture2D(normalMap,p.yx*vec2(8.6,4.1)-vec2(clock*.021,clock*.012)).yx-.5;
     vec2 waves=(a+.62*b)*vec2(.043,.196);
     vec3 reflection=texture2D(mirrorMap,clamp(st+waves,.002,.998)).rgb;
     float grazing=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
     vec3 sky=mix(vec3(.065,.079,.059),vec3(.21,.23,.24),grazing);
     vec3 image=mix(sky,reflection,reflecting);
     float crest=smoothstep(.16,.45,a.x+b.y*.67);
     vec3 depthTint=mix(vec3(.018,.042,.036),vec3(.09,.125,.12),grazing);
     outgoingLight=outgoingLight*.46+image*(.19+.52*grazing)+depthTint*.44;
     outgoingLight+=vec3(.14,.16,.17)*crest*(.25+.75*grazing);
     if(illustrated>.5){
       vec2 current=p+vec2(.15*sin(p.y*3.),.05*sin(p.x*3.+p.y));
       float ripple=brokenStroke(current*vec2(2.5,21.));
       float sparkle=brokenStroke(current*vec2(7.,49.));
       vec3 wash=mix(vec3(.032,.089,.099),vec3(.13,.233,.258),
                     .5+.35*sin(p.y*5.+sin(p.x*2.))+.15*cos(p.x*4.));
       outgoingLight=mix(outgoingLight,wash,.68-.43*grazing);
       outgoingLight+=vec3(.38,.42,.4)*(max(0.,ripple)+.53*max(0.,sparkle));
     }
     #include <opaque_fragment>
   `,
      );
  };
  const river = mesh(v, water, mat, false);
  const camera = v.camera.clone(),
    up = new Vector(0, 1, 0),
    plane = new ClipPlane();
  camera.layers.set(3);
  let target;
  const renderer = v.renderer;
  // Only opt scenery already built by the landscape into the mirror pass.
  v.battlefieldRoot.traverse((obj) => {
    if (obj.isMesh && obj !== river) obj.layers.enable(3);
  });
  v.scene.traverse((obj) => {
    if (obj.isLight && !obj.isPointLight) obj.layers.enable(3);
  });
  v.drawReflection = () => {
    uniforms.clock.value = v.elapsed;
    uniforms.reflecting.value = 0;
    if (
      v.qualityTier !== "high" ||
      v.controls.getDistance() > 8 ||
      v.camera.position.y < 0.14
    )
      return;
    const eye = v.camera.position;
    if (
      !v.riverTiles.some((t) => (t.x - eye.x) ** 2 + (t.z - eye.z) ** 2 < 100)
    )
      return;
    if (!target) {
      target = new RenderTarget(512, 256);
      uniforms.mirrorMap.value = target.texture;
    }
    camera.position.copy(eye);
    camera.position.y = 0.22 - eye.y;
    const aim = v.camera.getWorldDirection(new Vector());
    aim.y = -aim.y;
    camera.up.set(0, 1, 0);
    camera.lookAt(aim.add(camera.position));
    camera.updateMatrixWorld();
    camera.projectionMatrix.copy(v.camera.projectionMatrix);
    // Oblique near plane removes terrain on the underside of the water.
    plane.set(up, -0.11).applyMatrix4(camera.matrixWorldInverse);
    const n = plane.normal,
      m = camera.projectionMatrix.elements;
    const k =
      2 /
      ((n.x * (Math.sign(n.x) + m[8])) / m[0] +
        (n.y * (Math.sign(n.y) + m[9])) / m[5] -
        n.z +
        (plane.constant * (1 + m[10])) / m[14]);
    m[2] = n.x * k;
    m[6] = n.y * k;
    m[10] = n.z * k + 1;
    m[14] = plane.constant * k;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const old = renderer.getRenderTarget(),
      shadows = renderer.shadowMap.enabled;
    try {
      renderer.shadowMap.enabled = false;
      renderer.setRenderTarget(target);
      renderer.render(v.scene, camera);
      uniforms.reflecting.value = 1;
    } finally {
      renderer.setRenderTarget(old);
      renderer.shadowMap.enabled = shadows;
    }
  };
  v.disposeReflection = () => target?.dispose();
}
