/* EL MISMO REVELADO QUE LA APP MÓVIL.
 *
 * Los valores de referencia los genera `RecipeLook.From` de ReelUs.Core (repo
 * Multiplataforma/reelus) para cada película y algunas combinaciones de estilo,
 * objetivo e intensidad. Si alguien toca el catálogo o la matriz de un lado y
 * no del otro, esto falla. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMatrix, FILMS, filmById, IDENTITY } from './films.ts';
import { lookFor } from './recipe.ts';

type Ref = { filmId: string; lensId: string; styleId: string; intensity: number; m: number[]; vignette: number; grain: number; leak: number; stamp: boolean };

const REF: Ref[] = [{"filmId":"original","lensId":"standard","styleId":"natural","intensity":1,"m":[1,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,1,0],"vignette":0,"grain":0,"leak":0,"stamp":false},
{"filmId":"golden400","lensId":"standard","styleId":"natural","intensity":1,"m":[1.330967,-0.116128415,-0.009586659,0,0.00080475677,-0.037960958,1.1287234,-0.009586659,0,-0.00029694661,-0.037960958,-0.116128415,1.0083876,0,0.00080475677,0,0,0,1,0],"vignette":0.15,"grain":0.1,"leak":0,"stamp":false},
{"filmId":"portrait160","lensId":"standard","styleId":"natural","intensity":1,"m":[0.8247491,0.0887298,0.008356689,0,0.10331179,0.027589146,0.85083073,0.008356689,0,0.10249392,0.027589146,0.0887298,0.7193532,0,0.11309579,0,0,0,1,0],"vignette":0.1,"grain":0.06,"leak":0,"stamp":false},
{"filmId":"vivid100","lensId":"standard","styleId":"natural","intensity":1,"m":[1.6175059,-0.36538133,-0.03826355,0,-0.14,-0.104605995,1.4226986,-0.03826355,0,-0.14,-0.104605995,-0.36538133,1.8166178,0,-0.14,0,0,0,1,0],"vignette":0.18,"grain":0.05,"leak":0,"stamp":false},
{"filmId":"vintage200","lensId":"standard","styleId":"natural","intensity":1,"m":[0.6523091,0.17107521,0.015227673,0,0.13035014,0.05447154,0.72920644,0.015227673,0,0.12954256,0.05447154,0.17107521,0.50735,0,0.13035014,0,0,0,1,0],"vignette":0.3,"grain":0.14,"leak":0,"stamp":false},
{"filmId":"expired98","lensId":"standard","styleId":"natural","intensity":1,"m":[0.6570063,0.14226261,0.013926742,0,0.20492944,0.050171725,0.6537534,0.013926742,0,0.16466784,0.050171725,0.14226261,0.5099327,0,0.19573945,0,0,0,1,0],"vignette":0.3,"grain":0.18,"leak":0.55,"stamp":false},
{"filmId":"cross200","lensId":"standard","styleId":"natural","intensity":1,"m":[1.7234498,-0.30767068,-0.022327095,0,-0.15970959,-0.08891752,1.5564789,-0.022327095,0,-0.13223708,-0.08891752,-0.30767068,1.3177112,0,-0.10024958,0,0,0,1,0],"vignette":0.4,"grain":0.1,"leak":0,"stamp":false},
{"filmId":"cine500t","lensId":"standard","styleId":"natural","intensity":1,"m":[0.9859011,0.03985637,0.0045138747,0,-0.063966915,0.010909645,1.0986803,0.0045138747,0,-0.0373424,0.010909645,0.03985637,1.1923753,0,-0.02934492,0,0,0,1,0],"vignette":0.25,"grain":0.1,"leak":0,"stamp":false},
{"filmId":"night800","lensId":"standard","styleId":"natural","intensity":1,"m":[1.0344603,0.07326106,0.008753985,0,-0.17566319,0.01877689,1.2512563,0.008753985,0,-0.17460616,0.01877689,0.07326106,1.403087,0,-0.17566319,0,0,0,1,0],"vignette":0.35,"grain":0.16,"leak":0,"stamp":false},
{"filmId":"mono400","lensId":"standard","styleId":"natural","intensity":1,"m":[0.23554039,0.79237294,0.07999066,0,-0.052152004,0.23554038,0.79237294,0.07999066,0,-0.052152004,0.23554038,0.79237294,0.079990685,0,-0.052152004,0,0,0,1,0],"vignette":0.2,"grain":0.18,"leak":0,"stamp":false},
{"filmId":"mono3200","lensId":"standard","styleId":"natural","intensity":1,"m":[0.30826998,1.03704,0.10469,0,-0.25500003,0.30827,1.03704,0.10469,0,-0.25500003,0.30827,1.03704,0.104690015,0,-0.25500003,0,0,0,1,0],"vignette":0.3,"grain":0.26,"leak":0,"stamp":false},
{"filmId":"sepia","lensId":"standard","styleId":"natural","intensity":1,"m":[0.20826465,0.70061564,0.07072769,0,0.08402401,0.20826465,0.70061564,0.07072769,0,0.04080601,0.20826465,0.70061564,0.070727706,0,-0.03122399,0,0,0,1,0],"vignette":0.35,"grain":0.14,"leak":0,"stamp":false},
{"filmId":"instant","lensId":"standard","styleId":"natural","intensity":1,"m":[0.6373407,0.12235939,0.01111682,0,0.18120873,0.036055528,0.7289303,0.01111682,0,0.20565951,0.036055528,0.12235939,0.55701953,0,0.21368873,0,0,0,1,0],"vignette":0.38,"grain":0.06,"leak":0,"stamp":false},
{"filmId":"disposable","lensId":"standard","styleId":"natural","intensity":1,"m":[1.3569095,-0.10574794,-0.009038443,0,-0.0430896,-0.03162892,1.2742586,-0.009038443,0,-0.03957266,-0.03162892,-0.10574794,1.1593659,0,-0.0430896,0,0,0,1,0],"vignette":0.45,"grain":0.12,"leak":0,"stamp":true},
{"filmId":"flash27","lensId":"standard","styleId":"natural","intensity":1,"m":[1.3502164,-0.045772757,-0.0047367774,0,-0.039999984,-0.01380912,1.2982272,-0.0047367774,0,-0.039999984,-0.01380912,-0.045772757,1.3729975,0,-0.039999984,0,0,0,1,0],"vignette":0.6,"grain":0.1,"leak":0,"stamp":true},
{"filmId":"ccd2005","lensId":"standard","styleId":"natural","intensity":1,"m":[1.2825612,-0.18040279,-0.02031977,0,-0.033802137,-0.051130686,1.2183882,-0.02031977,0,-0.03506484,-0.051130686,-0.18040279,1.5403775,0,-0.033802137,0,0,0,1,0],"vignette":0.05,"grain":0,"leak":0,"stamp":true},
{"filmId":"digi2000","lensId":"standard","styleId":"natural","intensity":1,"m":[1.1488969,0.08159981,0.0092750965,0,-0.043064132,0.026513204,1.1084428,0.0092750965,0,-0.049007915,0.026513204,0.08159981,1.1654502,0,-0.043064132,0,0,0,1,0],"vignette":0.1,"grain":0.08,"leak":0,"stamp":true},
{"filmId":"golden400","lensId":"standard","styleId":"natural","intensity":0.6,"m":[1.1985801,-0.069677055,-0.005751996,0,0.00048285408,-0.022776576,1.077234,-0.005751996,0,-0.00017816797,-0.022776576,-0.069677055,1.0050325,0,0.00048285408,0,0,0,1,0],"vignette":0.09,"grain":0.060000002,"leak":0,"stamp":false},
{"filmId":"golden400","lensId":"standard","styleId":"retro","intensity":0.6,"m":[1.0747329,-0.0014343616,-0.00015555508,0,0.037961923,0.0007441698,0.9780074,2.8871E-06,0,0.037385225,0.0015528798,0.002958905,0.8258186,0,0.03793148,0,0,0,1,0],"vignette":0.24000001,"grain":0.060000002,"leak":0,"stamp":false},
{"filmId":"golden400","lensId":"standard","styleId":"cinematic","intensity":0.6,"m":[1.2449819,-0.022153681,-0.0009588911,0,-0.03752581,-0.0060856934,1.1176167,-0.00076799793,0,-0.03819741,-0.00755718,-0.024342798,1.0666159,0,-0.037510637,0,0,0,1,0],"vignette":0.3,"grain":0.060000002,"leak":0,"stamp":false},
{"filmId":"golden400","lensId":"standard","styleId":"matte","intensity":0.6,"m":[1.0644563,-0.038362797,-0.0030049926,0,0.0490742,-0.012801108,0.9732322,-0.0030049921,0,0.048491165,-0.012801109,-0.038362794,0.88852406,0,0.0490742,0,0,0,1,0],"vignette":0.09,"grain":0.060000002,"leak":0,"stamp":false},
{"filmId":"golden400","lensId":"standard","styleId":"vivid","intensity":0.6,"m":[1.3932115,-0.18995939,-0.01643193,0,-0.023426585,-0.06088705,1.1755071,-0.01643193,0,-0.024213571,-0.060887054,-0.18995938,1.1869677,0,-0.023426585,0,0,0,1,0],"vignette":0.09,"grain":0.060000002,"leak":0,"stamp":false},
{"filmId":"expired98","lensId":"fisheye","styleId":"retro","intensity":0.35,"m":[0.82816106,0.07624439,0.0073127216,0,0.091479145,0.025927445,0.8330432,0.007234399,0,0.07744912,0.025563741,0.07441303,0.74272114,0,0.0859683,0,0,0,1,0],"vignette":0.1925,"grain":0.063,"leak":0.1925,"stamp":false},
{"filmId":"sepia","lensId":"softfocus","styleId":"cinematic","intensity":1,"m":[0.24019793,0.8080412,0.08157238,0,0.029138833,0.22867839,0.7692888,0.0776603,0,-0.018133026,0.25110337,0.8447279,0.08527595,0,-0.092535615,0,0,0,1,0],"vignette":0.7,"grain":0.14,"leak":0,"stamp":false}];

const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-4, `${what}: ${a} ≠ ${b}`);

test('el catálogo tiene las mismas películas y en el mismo orden que la app', () => {
  const ids = REF.filter((r) => r.lensId === 'standard' && r.styleId === 'natural' && r.intensity === 1).map((r) => r.filmId);
  assert.deepEqual(FILMS.map((f) => f.id), ids);
});

for (const r of REF) {
  test(`receta ${r.filmId} · ${r.lensId} · ${r.styleId} · ${r.intensity}: misma matriz y efectos`, () => {
    const look = lookFor(r);
    look.color.slice(0, 20).forEach((v, i) => close(v, r.m[i], `m[${i}]`));
    close(look.vignette, r.vignette, 'viñeta');
    close(look.grain, r.grain, 'grano');
    close(look.lightLeak, r.leak, 'fuga de luz');
    assert.equal(look.dateStamp, r.stamp);
  });
}

test('ORIGINAL no toca el color', () => {
  assert.deepEqual(lookFor({ filmId: 'original', lensId: 'standard', styleId: 'natural', intensity: 1 }).color, IDENTITY);
});

test('los blanco y negro salen grises', () => {
  const [r, g, b] = applyMatrix(lookFor({ filmId: 'mono400', lensId: 'standard', styleId: 'natural', intensity: 1 }).color, 0.8, 0.2, 0.1);
  close(r, g, 'r/g');
  close(g, b, 'g/b');
});

test('los ids antiguos de la web se revelan con su equivalente de la app', () => {
  assert.equal(filmById('desechable').id, 'disposable');
  assert.equal(filmById('cromo').id, 'vivid100');
  assert.equal(filmById('nocturna').id, 'flash27');
  assert.equal(filmById('caducado').id, 'expired98');
  assert.equal(filmById('bn').id, 'mono400');
});
