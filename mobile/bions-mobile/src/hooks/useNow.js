import { useEffect, useState } from 'react';

/**
 * Waktu sekarang yang diperbarui tiap 30 detik, untuk hitungan mundur sesi bursa tanpa request baru.
 * @returns {number} Milidetik, seperti Date.now().
 */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
