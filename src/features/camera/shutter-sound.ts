/* --------------------------- sonido de cámara ------------------------ *
 *  Un chasquido sintetizado: ruido filtrado con caída rápida. No hay archivos
 *  de audio que descargar y el contexto se cierra en cuanto suena, que es lo
 *  que evita quedarse con un AudioContext abierto por disparo.
 * --------------------------------------------------------------------- */

type Burst = { duration?: number; freq?: number; gain?: number; decay?: number };

function noiseBurst({ duration = 0.09, freq = 2400, gain = 0.35, decay = 6 }: Burst): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * duration), ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, decay);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const g = ac.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(ac.destination);
    src.start(ac.currentTime);
    setTimeout(() => { void ac.close(); }, 500);
  } catch { /* sin audio, sin drama */ }
}

export const playShutter = () => noiseBurst({});
export const playDialClick = () => noiseBurst({ duration: 0.035, freq: 4200, gain: 0.18, decay: 10 });
