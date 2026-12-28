// The High path is hardware-scaled. Both paths share the terrain and units.
// Restrict supersampling to small render buffers so a 4K screen stays native.
export function displayBudget(width, height, dpr, quality, mobile, software) {
  // Boolean values remain valid for callers using the original two tiers.
  if (quality === "balanced") return { ratio: 1, samples: 0, shadow: 2048 };
  if (!quality || quality === "low") return { ratio: 1, samples: 0, shadow: 1024 };
  if (mobile || software)
    return {
      ratio: Math.min(dpr, mobile ? 1.2 : 1.5),
      samples: 0,
      shadow: mobile ? 1536 : 2048,
    };
  const pixels = Math.max(1, width * height);
  const ratio = Math.max(1, Math.min(2, dpr, Math.sqrt(8294400 / pixels)));
  return {
    ratio,
    samples: pixels * ratio * ratio <= 2400000 ? 4 : 0,
    shadow: 3072,
  };
}

// The visible dome and the lighting probe use the same cloud panorama. The
// lower hemisphere represents light bouncing off fields and wooded ground.
export function paintProbe(ctx, image) {
  const { width, height } = ctx.canvas;
  ctx.drawImage(image, 0, 0, width, height);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "rgba(98,129,169,.10)");
  sky.addColorStop(0.47, "rgba(178,195,212,.14)");
  sky.addColorStop(0.5, "#909991");
  sky.addColorStop(0.54, "#616855");
  sky.addColorStop(1, "#38342b");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
}

export function outdoorLight(view, close) {
  const clear = view.weather === "clear";
  const rain = view.weather === "rain",
    snow = view.weather === "snow";
  const { hemi, sun, scene, sky } = view;
  // Keep the map readable above the canopy. Let skylight fill the shadows
  // near ground level and wet steel reflect the much brighter sky.
  hemi.color.setHex(clear ? 0xc0d6ff : 0xd3dff0);
  hemi.groundColor.setHex(snow ? 0xd1d7dd : 0x928367);
  hemi.intensity = clear ? 1.19 - .10 * close : snow ? 1.88 : 1.52 + .36 * close;
  // Cloud cover spreads the key light. Preserve contact below vehicles
  // without cutting hard black leaf silhouettes into the ground.
  sun.shadow.intensity = clear ? .94 : (rain ? .58 : .67);
  sun.shadow.radius = clear ? 1.1 : 2.1;
  sun.color.setHex(clear ? 0xffebcb : 0xe3ecfa);
  sun.intensity = clear ? 4.95 + close * 1.48 : rain ? 1.67 : 2.31;
  sun.position.y = clear ? 23 - 6 * close : 38;
  scene.environmentIntensity = clear ? 0.58 : 0.56;
  scene.fog.color.setHex(
    clear ? 0x98afbe : rain ? 0x91a1af : snow ? 0xd0d5dd : 0xb6c2ca,
  );
  if (clear) {
    scene.fog.near *= 0.93;
    scene.fog.far += 18 * close;
  }
  sky.material.color.setScalar(clear ? 1.27 : 0.74);
  view.renderer.toneMappingExposure = clear ? 1.04 : 1.01;
}

// Project broken cloud onto the sun-facing plane. Apply only to the key
// light so shade retains sky bounce, reflections and the light from fires.
export const cloudLight = `
#if defined(STANDARD) && defined(USE_ENVMAP) && defined(USE_SHADOWMAP) && ( UNROLLED_LOOP_INDEX == 0 )
{
  vec3 site = cameraPosition + geometryPosition * mat3(viewMatrix);
  vec3 ray = directLight.direction * mat3(viewMatrix);
  vec2 p = site.xz - site.y * ray.xz / max(.25,ray.y);
  vec2 ridge = mat2(.81,.59,-.59,.81)*p;
  float folds = sin(dot(ridge,vec2(.32,.47))) + .47*sin(dot(ridge,vec2(-.97,.64)));
  float clouds = sin(ridge.y*.39 + folds*.55) + .69*sin(ridge.x*.24 - ridge.y*.17)
               + .26*folds + .12*sin(dot(p,vec2(1.74,1.28)));
  float shade = smoothstep(-.34,1.06,clouds);
  directLight.color *= mix(1.,.55,shade*smoothstep(.8,3.4,directLight.color.r));
}
#endif
`;
