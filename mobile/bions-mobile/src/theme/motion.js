import { cubicBezier } from 'react-native-reanimated';

/**
 * Lama (ms) dan lengkung gerakan, sama dengan web (frontend/src/styles/motion.css). Setiap gerakan berhenti sendiri dan
 * dimatikan bila pengguna mengurangi gerakan (hooks/useReduceMotion). Uang, galat, dan status berubah tanpa gerakan.
 */
export const TIME = { press: 90, fast: 140, enter: 180, panel: 240, accent: 360, sweep: 1100 };
export const EASE = {
  out: cubicBezier(0.2, 0, 0, 1),
  both: cubicBezier(0.4, 0, 0.2, 1),
  spring: cubicBezier(0.34, 1.56, 0.64, 1),
};

/**
 * Gaya untuk isi yang masuk. Buat di luar komponen. Keadaan awal menjadi gaya dasarnya dan keadaan akhir ditahan: tanpa
 * itu Android menggambar isi yang sudah jadi selama satu bingkai sebelum gerakannya mulai.
 */
export const entrance = (from, to, duration = TIME.panel) => ({
  ...from,
  animationName: { from, to },
  animationDuration: duration,
  animationTimingFunction: EASE.out,
  animationFillMode: 'forwards',
});

/** Latar dan garis tepi yang berganti karena dipilih (mo-tint di web). */
export const TINT = { transitionProperty: ['backgroundColor', 'borderColor'], transitionDuration: TIME.fast, transitionTimingFunction: EASE.out };
