#!/usr/bin/env node
// @dreamariner/dsh-notify :: 音效试听生成器
//
// 干什么：把通知音效的候选方案渲染成 WAV，供人耳试听挑选。手写 DSP，纯 node，
// 不依赖浏览器或 Web Audio。
//
// 为什么要有它：调音色只能靠耳朵。改代码 + 重启实例 + 跑一轮真实对话的循环
// 一轮几十秒还只能听一个，这个脚本一次生成多个候选。
//
// 三个关键手法（前面几版都缺）：
//   ① 下行滑音：水滴、水泡的「噗噜」是音高快速下滑，上行滑音听感是电子提示音；
//   ② 混响：水下感 = 低通 + 空间混响，只做低通的声音是干的；
//   ③ 打击式包络：可爱的水声是快速起音 + 快速衰减（木琴/水琴），不是持续音。
//
// 用法：node scripts/preview-sound.mjs [输出目录]

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SR = 44_100
const OUT = resolve(process.argv[2] ?? '/tmp/sound-candidates')

// ── DSP 基础 ────────────────────────────────────────────────────────────────

/** 线性同余伪随机，保证每次渲染结果一致。 */
function noise(n, seed = 1) {
  const out = new Float32Array(n)
  let s = seed >>> 0
  for (let i = 0; i < n; i += 1) {
    s = (s * 1664525 + 1013904223) >>> 0
    out[i] = (s / 0xffffffff) * 2 - 1
  }
  return out
}

/** 二阶低通（Butterworth 近似）。 */
function lowpass(buf, cutoffHz) {
  const w = (2 * Math.PI * cutoffHz) / SR
  const cosw = Math.cos(w)
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2)
  const b0 = (1 - cosw) / 2, b1 = 1 - cosw, b2 = (1 - cosw) / 2
  const a0 = 1 + alpha, a1 = -2 * cosw, a2 = 1 - alpha
  const out = new Float32Array(buf.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < buf.length; i += 1) {
    const x0 = buf[i]
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    out[i] = y0
    x2 = x1; x1 = x0; y2 = y1; y1 = y0
  }
  return out
}

/** 梳状滤波器（混响的基本构件）。 */
function comb(buf, delay, feedback) {
  const out = new Float32Array(buf.length)
  for (let i = 0; i < buf.length; i += 1) {
    out[i] = buf[i] + (i >= delay ? out[i - delay] * feedback : 0)
  }
  return out
}

/** 全通滤波器（混响的扩散级）。 */
function allpass(buf, delay, g) {
  const out = new Float32Array(buf.length)
  for (let i = 0; i < buf.length; i += 1) {
    const d = i - delay
    const xd = d >= 0 ? buf[d] : 0
    const yd = d >= 0 ? out[d] : 0
    out[i] = -g * buf[i] + xd + g * yd
  }
  return out
}

/**
 * 轻混响：长延时 + 低湿声 + 返送低通。
 *
 * 为什么不用短延时梳状：20~30ms 的梳状混响会与音符本身产生拍频和相位感，
 * 叠在音高偏移上就是「磁带机变声」。这里延时拉到 40~60ms，湿声压到 0.1 上下，
 * 返送再低通，只留一点空间尾巴。
 */
function reverb(buf, wet = 0.1, feedback = 0.45) {
  const delays = [1789, 1907, 2039, 2161]
  const combs = delays.map((d, i) => comb(buf, d + i * 37, feedback))
  const wetBuf = new Float32Array(buf.length)
  for (const c of combs) for (let i = 0; i < c.length; i += 1) wetBuf[i] += c[i] / combs.length
  const damped = lowpass(wetBuf, 2200)
  const out = new Float32Array(buf.length)
  for (let i = 0; i < buf.length; i += 1) out[i] = buf[i] * (1 - wet) + damped[i] * wet
  return out
}

/**
 * 按 RMS 归一到统一响度。峰值超限时优先「压峰值」而不是降整体增益，
 * 这样响度能对齐又不削波。
 * 为什么不用峰值归一：窄带信号（水泡）峰值高但能量低，按峰值归一会听起来
 * 明显比宽带的木质音轻，各候选没法公平比较。
 */
function normalize(buf, targetRms = 0.12, maxPeak = 0.9) {
  let rms = 0
  for (const v of buf) rms += v * v
  rms = Math.sqrt(rms / buf.length)
  if (rms === 0) return buf
  const gain = targetRms / rms
  let peak = 0
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] *= gain
    peak = Math.max(peak, Math.abs(buf[i]))
  }
  if (peak > maxPeak) {
    // 软限幅：超过阈值的部分按 tanh 压缩，保住响度又不产生硬削波失真
    const knee = maxPeak * 0.7
    for (let i = 0; i < buf.length; i += 1) {
      const x = buf[i]
      if (Math.abs(x) > knee) {
        const sign = x < 0 ? -1 : 1
        const over = (Math.abs(x) - knee) / (maxPeak - knee)
        buf[i] = sign * (knee + (maxPeak - knee) * Math.tanh(over))
      }
    }
  }
  return buf
}

function encodeWav(samples) {
  const n = samples.length
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i += 1) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2)
  }
  return buf
}

// ── 音符合成 ────────────────────────────────────────────────────────────────

/**
 * 一个「噗」音：柔起音 + 音高下滑 + 打击式衰减。
 * @param opts.fromHz 起始频率
 * @param opts.toHz 结束频率（低于起始 = 下行滑音，水声的关键）
 * @param opts.duration 时长（秒）
 * @param opts.decay 衰减速率（越大越短促）
 * @param opts.burst 起音爆破的音量（0 = 无；爆破越强越「打扰」）
 * @param opts.attack 起音时长（秒）。越长越柔，越不吓人。
 * @param opts.harmonic 二次谐波比例（0 = 纯正弦，>0 更「实」）
 */
function plop(opts) {
  const { fromHz, toHz, duration, decay = 18, burst = 0, attack = 0.012, harmonic = 0, bend = 0.35 } = opts
  const n = Math.floor(duration * SR)
  const out = new Float32Array(n)
  const burstSamples = Math.floor(0.012 * SR)
  const burstNoise = burst > 0 ? lowpass(noise(burstSamples, Math.round(fromHz)), 3000) : null
  let phase = 0
  for (let i = 0; i < n; i += 1) {
    const t = i / SR
    const u = t / duration
    // 前 35% 时间完成主要下滑，后段缓慢收尾：听感上像「啵」的尾巴
    const k = u < bend ? u / bend : 1
    const freq = fromHz * ((toHz / fromHz) ** k)
    // 软起音用正弦形抬升，硬起音（attack 很小）就退化成快速爬升
    const rise = Math.min(1, t / attack)
    const softAttack = rise * rise * (3 - 2 * rise)
    const env = softAttack * Math.exp(-t * decay) * Math.min(1, (duration - t) / 0.03)
    const tone = Math.sin(phase) + harmonic * Math.sin(2 * phase)
    const burstPart = burstNoise !== null && i < burstSamples
      ? burstNoise[i] * burst * Math.exp(-(i / SR) * 320)
      : 0
    out[i] = (tone * env + burstPart)
    phase += (2 * Math.PI * freq) / SR
  }
  return out
}

/**
 * 一个木琴音：FM 合成，快速衰减，音色温暖不刺耳。
 * @param opts.f0 基频
 * @param opts.duration 时长
 * @param opts.ratio 调制比（整数比 = 谐波音色，非整数 = 金属感）
 * @param opts.index 调制指数（越大泛音越丰富）
 */
function marimba({ f0, duration, ratio = 4, index = 1.6, decay = 16 }) {
  const n = Math.floor(duration * SR)
  const out = new Float32Array(n)
  let cp = 0, mp = 0
  for (let i = 0; i < n; i += 1) {
    const t = i / SR
    const attack = Math.min(1, t / 0.004)
    const env = attack * Math.exp(-t * decay) * Math.min(1, (duration - t) / 0.02)
    const modIndex = index * Math.exp(-t * 9)
    out[i] = Math.sin(cp + Math.sin(mp) * modIndex) * env
    cp += (2 * Math.PI * f0) / SR
    mp += (2 * Math.PI * f0 * ratio) / SR
  }
  return out
}

/**
 * 柔和的「啵」。
 *
 * 两次失真诊断（都用测量确认）：
 *   ① 第一版：音高曲线在 25% 处有硬拐点 + 5.5Hz 颤音，两个调制打架，实测基频
 *      偏离目标 12%。
 *   ② 第二版：拐点修掉了，但 overshoot 给到 18~32%，那是 3~5 个半音的缓慢上滑
 *      扫频且贯穿整个音符，听感就是「磁带机变速」。
 *
 * 这一版：音高偏移压到 3% 以内（不到半个半音），在音符前 20% 内收敛，之后平稳。
 * 无颤音、无二次谐波（谐波会与滑音产生拍频）。
 */
function boing({ f0, overshoot = 0.03, duration = 0.3, decay = 8, attack = 0.014 }) {
  const n = Math.floor(duration * SR)
  const out = new Float32Array(n)
  const settle = 0.2
  let phase = 0
  for (let i = 0; i < n; i += 1) {
    const t = i / SR
    const u = Math.min(1, t / duration)
    const k = Math.min(1, u / settle)
    const bend = (1 - Math.cos(Math.PI * k)) / 2
    const freq = f0 * (1 + overshoot * bend)
    const r = Math.min(1, t / attack)
    const soft = r * r * (3 - 2 * r)
    const env = soft * Math.exp(-t * decay) * Math.min(1, (duration - t) / 0.045)
    out[i] = Math.sin(phase) * env
    phase += (2 * Math.PI * freq) / SR
  }
  return out
}

/** 水花质感：带通噪声，低电平铺在音下面，给出「湿」的空气感。 */
function splash({ duration, level = 0.05, seed = 3 }) {
  const n = Math.floor(duration * SR)
  const base = noise(n, seed)
  const band = lowpass(base, 2400)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const t = i / SR
    out[i] = band[i] * level * Math.exp(-t * 13) * Math.min(1, (duration - t) / 0.02)
  }
  return out
}

/** 把音符按起始时刻混进总轨。 */
function mix(notes, totalDuration) {
  const n = Math.floor(totalDuration * SR)
  const buf = new Float32Array(n)
  for (const { at, samples } of notes) {
    const offset = Math.floor(at * SR)
    for (let i = 0; i < samples.length; i += 1) {
      const j = offset + i
      if (j < n) buf[j] += samples[i]
    }
  }
  return buf
}

/** 渲染一条候选：混音 → 低通 → 混响 → 归一化 → 写 WAV。 */
function render(name, notes, opts = {}) {
  const { cutoff = 3000, wet = 0.22, tail = 0.06 } = opts
  const total = Math.max(...notes.map((x) => x.at + x.samples.length / SR)) + tail
  let buf = mix(notes, total)
  if (cutoff > 0) buf = lowpass(buf, cutoff)
  if (wet > 0) buf = reverb(buf, wet)
  normalize(buf)
  writeFileSync(join(OUT, `${name}.wav`), encodeWav(buf))
  let peak = 0, rms = 0
  for (const v of buf) { peak = Math.max(peak, Math.abs(v)); rms += v * v }
  rms = Math.sqrt(rms / buf.length)
  console.log(`${name}.wav  ${total.toFixed(2)}s  peak=${peak.toFixed(2)} rms=${rms.toFixed(4)}`)
}

// ── 水泡音（这一版的核心）────────────────────────────────────────────────

/**
 * 一个水泡音「啵」。
 *
 * 设计依据（踩过的坑）：真实水泡**有上行扫频**（气泡变小、共振升高），但
 * 扫频快慢决定听感：
 *   · 慢扫（跨 400ms）→ 音高在飘移 = 变速磁带
 *   · 快扫（跨 40~60ms）→ 来不及识别成音高，直接听成「啵」的音色
 * 所以水泡 = 短音符 + 快扫频 + 低基频，三者缺一不可。
 */
function bloop({ f0, ratio = 1.9, duration = 0.08, sweepFrac = 0.55, attack = 0.004, decay = 26, h2 = 0.22, bendDown = 0.06 }) {
  const n = Math.floor(duration * SR)
  const out = new Float32Array(n)
  let phase = 0
  const sweepEnd = duration * sweepFrac
  const peakF = f0 * ratio
  for (let i = 0; i < n; i += 1) {
    const t = i / SR
    let freq
    if (t < sweepEnd) {
      const u = t / sweepEnd
      freq = f0 * ((peakF / f0) ** u)
    } else {
      const u = Math.min(1, (t - sweepEnd) / Math.max(0.001, duration - sweepEnd))
      freq = peakF * (1 - bendDown * u)
    }
    const r = Math.min(1, t / attack)
    const soft = r * r * (3 - 2 * r)
    const env = soft * Math.exp(-t * decay) * Math.min(1, (duration - t) / 0.008)
    out[i] = (Math.sin(phase) + h2 * Math.sin(2 * phase)) * env
    phase += (2 * Math.PI * freq) / SR
  }
  return out
}

/** 水声底噪：极低电平的低通噪声，衬出「在水里」的空气感。 */
function waterBed(duration, level = 0.012, seed = 5) {
  const n = Math.floor(duration * SR)
  const out = new Float32Array(n)
  let st = seed >>> 0
  let lp = 0
  const a = Math.exp((-2 * Math.PI * 1400) / SR)
  for (let i = 0; i < n; i += 1) {
    st = (st * 1664525 + 1013904223) >>> 0
    const white = (st / 0xffffffff) * 2 - 1
    lp = a * lp + (1 - a) * white
    const t = i / SR
    out[i] = lp * level * Math.min(1, t / 0.05) * Math.min(1, (duration - t) / 0.1)
  }
  return out
}

// ── 候选 ────────────────────────────────────────────────────────────────────
// 这一版的目标：真正的小鱼吐泡泡「布鲁布鲁」。
// 三个必要条件：短音符（60~110ms）+ 快扫频（前 50% 内完成）+ 低基频（200~350Hz）。

mkdirSync(OUT, { recursive: true })
console.log(`[preview] 输出 ${OUT}\n`)

// 1. 单泡：一个「啵」，280→532Hz，80ms
render('1-单泡', [
  { at: 0, samples: bloop({ f0: 280, ratio: 1.9, duration: 0.08 }) },
], { wet: 0.2 })

// 2. 双泡：两声，间隔 200ms，第二声略高
render('2-双泡', [
  { at: 0, samples: bloop({ f0: 270, ratio: 1.85, duration: 0.085 }) },
  { at: 0.2, samples: bloop({ f0: 330, ratio: 1.95, duration: 0.08 }) },
], { wet: 0.22 })

// 3. 三泡从容：间隔 230ms，音高依次上抬
render('3-三泡', [
  { at: 0, samples: bloop({ f0: 260, ratio: 1.8, duration: 0.09, h2: 0.24 }) },
  { at: 0.23, samples: bloop({ f0: 300, ratio: 1.9, duration: 0.085 }) },
  { at: 0.46, samples: bloop({ f0: 350, ratio: 2.0, duration: 0.08 }) },
], { wet: 0.24 })

// 4. 咕噜：四泡挤在半秒内，像水底冒出一串
render('4-咕噜', [
  { at: 0, samples: bloop({ f0: 250, ratio: 1.7, duration: 0.07, decay: 30 }) },
  { at: 0.11, samples: bloop({ f0: 290, ratio: 1.8, duration: 0.065, decay: 32 }) },
  { at: 0.21, samples: bloop({ f0: 340, ratio: 1.95, duration: 0.06, decay: 34 }) },
  { at: 0.32, samples: bloop({ f0: 250, ratio: 1.7, duration: 0.075, decay: 28 }) },
], { wet: 0.25 })

// 5. 低泡：基频更低（200→380），更圆更闷，最「水下」
render('5-低泡', [
  { at: 0, samples: bloop({ f0: 200, ratio: 1.9, duration: 0.11, decay: 22, h2: 0.26 }) },
  { at: 0.24, samples: bloop({ f0: 240, ratio: 1.95, duration: 0.105, decay: 22, h2: 0.26 }) },
], { cutoff: 2600, wet: 0.28 })

// 6. 泡加水声：水泡叠极轻的水底噪声
render('6-泡加水声', [
  { at: 0, samples: waterBed(1.1, 0.014, 7) },
  { at: 0.05, samples: bloop({ f0: 275, ratio: 1.85, duration: 0.09 }) },
  { at: 0.27, samples: bloop({ f0: 320, ratio: 1.95, duration: 0.085 }) },
  { at: 0.5, samples: bloop({ f0: 290, ratio: 1.8, duration: 0.09 }) },
], { wet: 0.24 })

console.log('\n[preview] 试听：afplay <文件>')
