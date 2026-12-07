// La pared del tubo simulado de la demo: una textura de 40 m de largo «desenrollada» (ángulo × metro),
// generada a partir de una semilla. Lleva concreto con ruido, juntas cada metro, hoyos (las fugas que el
// filtro tiene que encontrar) y distractores que NO deben contar como fuga: grietas, raíces y manchas.

export const RADIO_M = 0.15; // tubo de 30 cm de diámetro
export const LARGO_M = 40;
export const TEXEL_M = 0.01; // 1 cm por texel
export const ANCHO_T = 96; // texeles de circunferencia (~1 cm cada uno)
export const LARGO_T = Math.round(LARGO_M / TEXEL_M); // 4000 texeles de largo

export interface Hoyo {
  metro: number; // a lo largo del tubo
  angulo: number; // radianes, 0 = derecha, π/2 = abajo (eje y de la pantalla hacia abajo)
  radio: number; // m
}

export interface Pared {
  /** Brillo de cada texel (0-255), fila = metro, columna = ángulo: pared[z * ANCHO_T + a]. */
  luz: Uint8ClampedArray;
  /** Tinte por texel: 0 concreto, 1 óxido/raíz (más cálido). */
  tinte: Uint8Array;
  hoyos: Hoyo[];
}

/** Pseudoaleatorio con semilla (xorshift32): la misma semilla da el mismo tubo. */
export function azar(semilla: number) {
  let s = semilla >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const idx = (z: number, a: number) => z * ANCHO_T + (((a % ANCHO_T) + ANCHO_T) % ANCHO_T);

/** Ruido de valor 2D suave, periódico alrededor del tubo (sin costura donde el ángulo da la vuelta). */
function ruido2(rnd: () => number, paso: number) {
  const na = Math.round(ANCHO_T / paso);
  const nz = Math.ceil(LARGO_T / paso) + 2;
  const n = new Float32Array(na * nz).map(() => rnd());
  const s = (f: number) => f * f * (3 - 2 * f);
  return (z: number, a: number) => {
    const fz = z / paso, fa = a / paso;
    const z0 = Math.floor(fz), a0 = Math.floor(fa);
    const tz = s(fz - z0), ta = s(fa - a0);
    const v = (zz: number, aa: number) => n[zz * na + (((aa % na) + na) % na)];
    const top = v(z0, a0) * (1 - ta) + v(z0, a0 + 1) * ta;
    const bot = v(z0 + 1, a0) * (1 - ta) + v(z0 + 1, a0 + 1) * ta;
    return top * (1 - tz) + bot * tz;
  };
}

/** Pinta un disco suave sobre la pared: mezcla hacia `valor` con borde de `suave` texeles. */
function disco(p: Pared, zc: number, ac: number, rz: number, ra: number, valor: number, suave: number, tinte = -1) {
  for (let dz = -Math.ceil(rz + suave); dz <= Math.ceil(rz + suave); dz++) {
    const z = Math.round(zc) + dz;
    if (z < 0 || z >= LARGO_T) continue;
    for (let da = -Math.ceil(ra + suave); da <= Math.ceil(ra + suave); da++) {
      const a = Math.round(ac) + da;
      const d = Math.hypot((z - zc) / rz, (a - ac) / ra);
      const r = Math.min(rz, ra);
      const k = Math.max(0, Math.min(1, (1 - d) * (r / Math.max(suave, 0.01)) + 0.5));
      if (k <= 0) continue;
      const i = idx(z, a);
      p.luz[i] = p.luz[i] * (1 - k) + valor * k;
      if (tinte >= 0 && k > 0.5) p.tinte[i] = tinte;
    }
  }
}

export function crearPared(semilla = 7, numHoyos = 8): Pared {
  const rnd = azar(semilla);
  const p: Pared = { luz: new Uint8ClampedArray(ANCHO_T * LARGO_T), tinte: new Uint8Array(ANCHO_T * LARGO_T), hoyos: [] };

  // concreto: base clara con ruido grueso y fino
  const grueso = ruido2(rnd, 24);
  const fino = ruido2(rnd, 4);
  for (let z = 0; z < LARGO_T; z++)
    for (let a = 0; a < ANCHO_T; a++) {
      const v = 182 + 30 * (grueso(z, a) - 0.5) + 16 * (fino(z, a) - 0.5) + 6 * (rnd() - 0.5);
      p.luz[z * ANCHO_T + a] = v;
    }

  // juntas: un anillo oscuro cada metro
  for (let m = 1; m < LARGO_M; m++) {
    const z = Math.round(m / TEXEL_M);
    for (let a = 0; a < ANCHO_T; a++) p.luz[idx(z, a)] *= 0.86; // visible, pero sin pasar el umbral del filtro
  }

  // manchas de humedad: grandes y de poco contraste (no pasan el umbral de 30)
  for (let i = 0; i < 70; i++) {
    disco(p, rnd() * LARGO_T, rnd() * ANCHO_T, 8 + rnd() * 18, 6 + rnd() * 12, 150, 10);
  }

  // hoyos primero (para que grietas y raíces no les pasen encima): separados al menos 2 m, lejos de las
  // juntas y fuera de la franja del agua (abajo)
  let intentos = 0;
  while (p.hoyos.length < numHoyos && intentos++ < 5000) {
    const metro = 3 + rnd() * (LARGO_M - 5);
    if (Math.abs(metro - Math.round(metro)) < 0.12) continue;
    if (p.hoyos.some((h) => Math.abs(h.metro - metro) < 2)) continue;
    const angulo = -Math.PI * 0.95 + rnd() * Math.PI * 1.15; // de la izquierda, por arriba, hasta la derecha
    const radio = 0.025 + rnd() * 0.015;
    p.hoyos.push({ metro, angulo, radio });
  }
  p.hoyos.sort((a, b) => a.metro - b.metro);
  const cercaDeHoyo = (z: number) => p.hoyos.some((h) => Math.abs(z * TEXEL_M - h.metro) < 0.25);

  // grietas: caminos delgados de 1 texel
  for (let i = 0; i < 26; i++) {
    let z = rnd() * LARGO_T;
    let a = rnd() * ANCHO_T;
    let dir = rnd() * Math.PI * 2;
    const largo = 20 + rnd() * 50;
    for (let k = 0; k < largo; k++) {
      dir += (rnd() - 0.5) * 0.6;
      z += Math.cos(dir);
      a += Math.sin(dir) * 0.8;
      if (z < 0 || z >= LARGO_T) break;
      if (!cercaDeHoyo(z)) p.luz[idx(Math.round(z), Math.round(a))] = 70;
    }
  }

  // raíces: manchas alargadas e irregulares (fallan redondez y relleno)
  for (let i = 0; i < 10; i++) {
    const z0 = 150 + rnd() * (LARGO_T - 300);
    const a0 = rnd() * ANCHO_T;
    const ang = rnd() * Math.PI;
    if (cercaDeHoyo(z0)) continue;
    for (let k = 0; k < 7; k++) {
      disco(p, z0 + Math.cos(ang) * k * 3.2, a0 + Math.sin(ang) * k * 3.2, 1.6, 1.6, 85, 1, 1);
      if (k % 2) disco(p, z0 + Math.cos(ang) * k * 3.2 + 3, a0 + Math.sin(ang) * k * 3.2 - 2, 1, 1, 95, 1, 1);
    }
  }

  for (const h of p.hoyos) {
    const zc = h.metro / TEXEL_M;
    const ac = ((h.angulo / (Math.PI * 2)) * ANCHO_T + ANCHO_T) % ANCHO_T;
    const r = h.radio / TEXEL_M;
    // hilo de agua tenue hacia el fondo del tubo (poco contraste: no cambia la forma del hoyo para el filtro)
    for (let k = 1; k < 18; k++) disco(p, zc + (rnd() - 0.5), ac + Math.sign(Math.cos(h.angulo)) * (r + k), 1.2, 1.2, 150, 1);
    disco(p, zc, ac, r + 1.2, r + 1.2, 120, 1.5); // borde roto, un poco más oscuro
    disco(p, zc, ac, r, r, 22, 0.8); // el hoyo
  }
  return p;
}

/** Texel de la pared en (ángulo en texeles, metro). Fuera del tubo regresa -1. */
export function muestra(aTex: number, metro: number): number {
  const z = Math.round(metro / TEXEL_M);
  if (z < 0 || z >= LARGO_T) return -1;
  return idx(z, Math.round(aTex));
}
