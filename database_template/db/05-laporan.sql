-- 05 View laporan untuk dashboard dan backend (Lab sesi 23) · BIONS ERD v1.1
-- Nama view: bns_lap_ringkasan, bns_lap_tanpa_pasangan, bns_cek_validasi, bns_query_utama.

-- 1. Ringkasan dashboard: aktivitas order per saham (JOIN instrument, order, eksekusi, biaya; data SIM saja)
CREATE OR REPLACE VIEW bns_lap_ringkasan AS
SELECT i.symbol                                   AS saham,
       i.name                                     AS nama_emiten,
       COUNT(o.order_id)                          AS jumlah_order,
       SUM(CASE WHEN f.lembar > 0 THEN 1 ELSE 0 END) AS order_tereksekusi,
       COALESCE(SUM(f.lembar), 0)                 AS lembar_tereksekusi,
       COALESCE(SUM(f.nilai), 0)                  AS nilai_transaksi,
       COALESCE(SUM(f.biaya), 0)                  AS total_biaya
FROM bns_instrument i
JOIN bns_trade_order o ON o.instrument_id = i.instrument_id
LEFT JOIN (SELECT ef.order_id,
                  SUM(ef.quantity)            AS lembar,
                  SUM(ef.quantity * ef.price) AS nilai,
                  SUM(COALESCE(c.biaya, 0))   AS biaya
           FROM bns_execution_fill ef
           LEFT JOIN (SELECT fill_id, SUM(amount) AS biaya FROM bns_fill_charge GROUP BY fill_id) c ON c.fill_id = ef.fill_id
           GROUP BY ef.order_id) f ON f.order_id = o.order_id
WHERE o.client_order_key LIKE 'SIM-%'
GROUP BY i.symbol, i.name;

-- 2. Data tanpa pasangan: akun simulasi yang belum pernah membuat order (LEFT JOIN ... IS NULL). Hasil: akun Rina.
CREATE OR REPLACE VIEW bns_lap_tanpa_pasangan AS
SELECT a.account_id, a.label AS akun, u.username, a.status, a.created_at
FROM bns_investment_account a
JOIN bns_app_users u ON u.user_id = a.user_id
LEFT JOIN bns_trade_order o ON o.account_id = a.account_id
WHERE o.order_id IS NULL;

-- 3. Validasi: HANYA data yang melanggar aturan bisnis lintas tabel. Data sehat = 0 baris.
CREATE OR REPLACE VIEW bns_cek_validasi AS
-- Setiap blok = satu aturan bisnis lintas tabel/baris yang tidak bisa (atau belum) ditegakkan CHECK. Data sehat = 0 baris.
SELECT 'EKSEKUSI_MELEBIHI_ORDER' AS aturan, 'BNS_TRADE_ORDER' AS tabel, CAST(o.order_id AS VARCHAR(60)) AS kunci,
       'Terisi ' || CAST(f.lembar AS VARCHAR(60)) || ' dari ' || CAST(o.quantity AS VARCHAR(60)) AS detail
FROM bns_trade_order o JOIN (SELECT order_id, SUM(quantity) AS lembar FROM bns_execution_fill GROUP BY order_id) f ON f.order_id = o.order_id
WHERE f.lembar > o.quantity
UNION ALL
SELECT 'STATUS_TIDAK_SESUAI_EKSEKUSI', 'BNS_TRADE_ORDER', CAST(o.order_id AS VARCHAR(60)), o.status || ' dengan ' || CAST(COALESCE(f.lembar, 0) AS VARCHAR(60)) || ' lembar terisi'
FROM bns_trade_order o LEFT JOIN (SELECT order_id, SUM(quantity) AS lembar FROM bns_execution_fill GROUP BY order_id) f ON f.order_id = o.order_id
WHERE (o.status = 'FILLED' AND COALESCE(f.lembar, 0) <> o.quantity)
   OR (o.status = 'PARTIALLY_FILLED' AND (COALESCE(f.lembar, 0) = 0 OR COALESCE(f.lembar, 0) >= o.quantity))
   OR (o.status IN ('QUEUED', 'PENDING_ACK', 'WORKING', 'REJECTED') AND COALESCE(f.lembar, 0) > 0)
UNION ALL
SELECT 'BUKAN_KELIPATAN_LOT', 'BNS_TRADE_ORDER', CAST(o.order_id AS VARCHAR(60)), CAST(o.quantity AS VARCHAR(60)) || ' lembar, lot ' || CAST(r.lot_size AS VARCHAR(60))
FROM bns_trade_order o JOIN bns_instrument_rule r ON r.instrument_rule_id = o.instrument_rule_id
WHERE MOD(o.quantity, r.lot_size) <> 0 OR r.instrument_id <> o.instrument_id
UNION ALL
SELECT 'HARGA_EKSEKUSI_MELANGGAR_LIMIT', 'BNS_EXECUTION_FILL', CAST(f.fill_id AS VARCHAR(60)), o.side || ' limit ' || CAST(o.limit_price AS VARCHAR(60)) || ', eksekusi ' || CAST(f.price AS VARCHAR(60))
FROM bns_execution_fill f JOIN bns_trade_order o ON o.order_id = f.order_id
WHERE (o.side = 'BUY' AND f.price > o.limit_price) OR (o.side = 'SELL' AND f.price < o.limit_price)
UNION ALL
SELECT 'JURNAL_TIDAK_SEIMBANG', 'BNS_LEDGER_JOURNAL', CAST(j.journal_id AS VARCHAR(60)), 'Debit ' || CAST(COALESCE(e.debit, 0) AS VARCHAR(60)) || ', kredit ' || CAST(COALESCE(e.kredit, 0) AS VARCHAR(60))
FROM bns_ledger_journal j
LEFT JOIN (SELECT journal_id, COUNT(*) AS baris,
                  SUM(CASE WHEN side = 'DEBIT' THEN amount ELSE 0 END) AS debit,
                  SUM(CASE WHEN side = 'CREDIT' THEN amount ELSE 0 END) AS kredit
           FROM bns_ledger_entry GROUP BY journal_id) e ON e.journal_id = j.journal_id
WHERE j.status = 'POSTED' AND (COALESCE(e.baris, 0) < 2 OR e.debit <> e.kredit)
UNION ALL
SELECT 'EKSEKUSI_TANPA_SETTLEMENT', 'BNS_EXECUTION_FILL', CAST(f.fill_id AS VARCHAR(60)), 'Order ' || CAST(f.order_id AS VARCHAR(60))
FROM bns_execution_fill f JOIN bns_trade_order o ON o.order_id = f.order_id
WHERE o.paper_run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bns_trade_settlement s WHERE s.fill_id = f.fill_id)
UNION ALL
SELECT 'SETTLEMENT_BUKAN_HARI_BURSA', 'BNS_TRADE_SETTLEMENT', CAST(s.trade_settlement_id AS VARCHAR(60)), CAST(ts.session_date AS VARCHAR(60))
FROM bns_trade_settlement s JOIN bns_trading_session ts ON ts.session_id = s.due_session_id
WHERE ts.is_settlement_day = 0
UNION ALL
SELECT 'RESERVASI_AKTIF_ORDER_SELESAI', 'BNS_ORDER_RESERVATION', CAST(r.order_reservation_id AS VARCHAR(60)), o.status
FROM bns_order_reservation r JOIN bns_trade_order o ON o.order_id = r.order_id
WHERE r.status = 'ACTIVE' AND o.status IN ('FILLED', 'CANCELED', 'REJECTED', 'EXPIRED')
UNION ALL
SELECT 'ORDER_RUN_BEDA_AKUN', 'BNS_TRADE_ORDER', CAST(o.order_id AS VARCHAR(60)), 'Run ' || CAST(o.paper_run_id AS VARCHAR(60))
FROM bns_trade_order o JOIN bns_paper_run p ON p.paper_run_id = o.paper_run_id
WHERE p.account_id <> o.account_id
UNION ALL
SELECT 'ORDER_PAPER_TANPA_RUN', 'BNS_TRADE_ORDER', CAST(o.order_id AS VARCHAR(60)), a.account_mode
FROM bns_trade_order o JOIN bns_investment_account a ON a.account_id = o.account_id
WHERE a.account_mode = 'PAPER' AND o.paper_run_id IS NULL
UNION ALL
SELECT 'PEMILIK_PERANGKAT_BERBEDA', 'BNS_DEVICE_VERIFICATION', CAST(v.device_verification_id AS VARCHAR(60)), 'Device milik user ' || CAST(d.user_id AS VARCHAR(60))
FROM bns_device_verification v JOIN bns_device d ON d.device_id = v.device_id
WHERE d.user_id <> v.user_id
UNION ALL
SELECT 'SITASI_BEDA_JAWABAN', 'BNS_AI_CITATION', CAST(c.ai_citation_id AS VARCHAR(60)), 'Run ' || CAST(c.run_id AS VARCHAR(60))
FROM bns_ai_citation c
LEFT JOIN bns_ai_answer_part p ON p.answer_part_id = c.answer_part_id
LEFT JOIN bns_ai_tool_call t ON t.tool_call_id = c.tool_call_id
WHERE (p.answer_part_id IS NOT NULL AND p.run_id <> c.run_id) OR (t.tool_call_id IS NOT NULL AND t.run_id <> c.run_id)
UNION ALL
SELECT 'BANDING_TANPA_KEPUTUSAN', 'BNS_SUPPORT_CASE', CAST(sc.case_id AS VARCHAR(60)), sc.appeal_resolution
FROM bns_support_case sc
WHERE sc.appeal_resolution IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM bns_moderation_action m WHERE m.appeal_case_id = sc.case_id AND m.supersedes_action_id = sc.moderation_action_id)
UNION ALL
SELECT 'AKSI_PERSETUJUAN_TIDAK_SESUAI', 'BNS_CONSENT_EVENT', CAST(e.consent_event_id AS VARCHAR(60)), p.policy_kind || ' / ' || e.action
FROM bns_consent_event e JOIN bns_consent_policy p ON p.consent_policy_id = e.consent_policy_id
WHERE (p.policy_kind = 'CONSENT' AND e.action NOT IN ('GRANT', 'REVOKE'))
   OR (p.policy_kind = 'TERMS' AND e.action NOT IN ('ACCEPT', 'DECLINE'))
UNION ALL
SELECT 'TOKEN_AKTIF_SESI_BERAKHIR', 'BNS_REFRESH_TOKEN', CAST(t.refresh_token_id AS VARCHAR(60)), 'Sesi ' || CAST(s.auth_session_id AS VARCHAR(60)) || ' ' || s.status
FROM bns_refresh_token t JOIN bns_auth_session s ON s.auth_session_id = t.auth_session_id
WHERE t.status = 'ACTIVE' AND (s.status <> 'ACTIVE' OR t.expires_at > s.expires_at)
UNION ALL
SELECT 'RUN_VERSI_ATURAN_BEDA', 'BNS_PAPER_RUN', CAST(p.paper_run_id AS VARCHAR(60)), p.rules_version || ' vs ' || sp.version_code
FROM bns_paper_run p JOIN bns_simulation_policy sp ON sp.simulation_policy_id = p.simulation_policy_id
WHERE p.rules_version <> sp.version_code
UNION ALL
SELECT 'JATUH_TEMPO_BUKAN_HARI_SETTLEMENT', 'BNS_TRADE_SETTLEMENT', CAST(s.trade_settlement_id AS VARCHAR(60)), CAST(s.due_at AS VARCHAR(60)) || ' vs ' || CAST(ts.session_date AS VARCHAR(60))
FROM bns_trade_settlement s JOIN bns_trading_session ts ON ts.session_id = s.due_session_id
WHERE s.due_at < CAST(ts.session_date AS TIMESTAMP) OR s.due_at >= CAST(ts.session_date AS TIMESTAMP) + INTERVAL '1' DAY
UNION ALL
SELECT 'EKSEKUSI_TANPA_JURNAL', 'BNS_EXECUTION_FILL', CAST(f.fill_id AS VARCHAR(60)), 'Order ' || CAST(f.order_id AS VARCHAR(60))
FROM bns_execution_fill f JOIN bns_trade_order o ON o.order_id = f.order_id
WHERE o.paper_run_id IS NOT NULL AND f.trade_journal_id IS NULL
UNION ALL
SELECT 'JURNAL_TANPA_SUMBER', 'BNS_LEDGER_JOURNAL', CAST(j.journal_id AS VARCHAR(60)), j.event_type || ' ' || j.event_key
FROM bns_ledger_journal j
WHERE j.status = 'POSTED' AND j.event_type IN ('TRADE', 'SETTLEMENT', 'TRANSFER')
  AND NOT EXISTS (SELECT 1 FROM bns_execution_fill f WHERE f.trade_journal_id = j.journal_id)
  AND NOT EXISTS (SELECT 1 FROM bns_trade_settlement s WHERE s.settlement_journal_id = j.journal_id)
  AND NOT EXISTS (SELECT 1 FROM bns_paper_transfer t WHERE t.journal_id = j.journal_id)
UNION ALL
SELECT 'POSISI_BEDA_EKSEKUSI', 'BNS_POSITION', CAST(ps.position_id AS VARCHAR(60)), 'Posisi ' || CAST(ps.total_quantity AS VARCHAR(60)) || ' lembar, eksekusi ' || CAST(f.lembar AS VARCHAR(60))
FROM bns_position ps
JOIN (SELECT o.paper_run_id, o.instrument_id, SUM(CASE WHEN o.side = 'BUY' THEN ef.quantity ELSE -ef.quantity END) AS lembar
      FROM bns_execution_fill ef JOIN bns_trade_order o ON o.order_id = ef.order_id
      GROUP BY o.paper_run_id, o.instrument_id) f ON f.paper_run_id = ps.paper_run_id AND f.instrument_id = ps.instrument_id
WHERE f.lembar <> ps.total_quantity
UNION ALL
SELECT 'RESERVASI_JUAL_MELEBIHI_SAHAM', 'BNS_POSITION', CAST(ps.position_id AS VARCHAR(60)), 'Dicadangkan ' || CAST(r.lembar AS VARCHAR(60)) || ' dari ' || CAST(ps.total_quantity AS VARCHAR(60)) || ' lembar'
FROM bns_position ps
JOIN (SELECT position_id, SUM(reserved_quantity) AS lembar FROM bns_order_reservation
      WHERE status = 'ACTIVE' AND position_id IS NOT NULL GROUP BY position_id) r ON r.position_id = ps.position_id
WHERE r.lembar > ps.total_quantity
UNION ALL
-- Daya beli (pasal 9.1 panduan): kas settle - dana dicadangkan order beli - utang beli belum settle - penarikan yang masih diproses
SELECT 'DAYA_BELI_NEGATIF', 'BNS_PAPER_RUN', CAST(x.paper_run_id AS VARCHAR(60)),
       'Kas ' || CAST(x.kas AS VARCHAR(60)) || ' - cadangan ' || CAST(x.cadangan AS VARCHAR(60)) || ' - utang ' || CAST(x.utang AS VARCHAR(60)) || ' - tarik ' || CAST(x.tarik AS VARCHAR(60))
FROM (SELECT p.paper_run_id,
             (SELECT COALESCE(SUM(CASE WHEN e.side = 'DEBIT' THEN e.amount ELSE -e.amount END), 0)
              FROM bns_ledger_account la JOIN bns_ledger_entry e ON e.ledger_account_id = la.ledger_account_id
              JOIN bns_ledger_journal j ON j.journal_id = e.journal_id AND j.status = 'POSTED'
              WHERE la.paper_run_id = p.paper_run_id AND la.code = 'SETTLED_CASH') AS kas,
             (SELECT COALESCE(SUM(r.reserved_cash), 0)
              FROM bns_order_reservation r JOIN bns_trade_order o ON o.order_id = r.order_id
              WHERE r.status = 'ACTIVE' AND o.paper_run_id = p.paper_run_id) AS cadangan,
             (SELECT COALESCE(SUM(CASE WHEN e.side = 'CREDIT' THEN e.amount ELSE -e.amount END), 0)
              FROM bns_ledger_account la JOIN bns_ledger_entry e ON e.ledger_account_id = la.ledger_account_id
              JOIN bns_ledger_journal j ON j.journal_id = e.journal_id AND j.status = 'POSTED'
              WHERE la.paper_run_id = p.paper_run_id AND la.code = 'PAYABLE') AS utang,
             (SELECT COALESCE(SUM(t.amount), 0)
              FROM bns_paper_transfer t JOIN bns_paper_cash_account c ON c.cash_account_id = t.cash_account_id
              WHERE c.paper_run_id = p.paper_run_id AND t.direction = 'WITHDRAW' AND t.status = 'REQUESTED') AS tarik
      FROM bns_paper_run p) x
WHERE x.kas - x.cadangan - x.utang - x.tarik < 0;

-- 4. Query utama aplikasi apa adanya: filter "=" pada akun + rentang waktu
CREATE OR REPLACE VIEW bns_query_utama AS
-- Riwayat order satu akun dalam satu bulan (layar "Order" di aplikasi). Nilai contoh: akun UJI-0042 (id 100042), Maret 2026.
SELECT o.order_id, o.client_order_key, i.symbol, o.side, o.quantity, o.limit_price, o.status, o.submitted_at
FROM bns_trade_order o
JOIN bns_instrument i ON i.instrument_id = o.instrument_id
WHERE o.account_id = 100042
  AND o.submitted_at >= TIMESTAMP '2026-03-01 00:00:00'
  AND o.submitted_at <  TIMESTAMP '2026-04-01 00:00:00';

-- Tampilkan hasilnya
SELECT * FROM bns_lap_ringkasan ORDER BY saham;
SELECT * FROM bns_lap_tanpa_pasangan;
SELECT COUNT(*) AS baris_bermasalah FROM bns_cek_validasi;
SELECT * FROM bns_query_utama ORDER BY submitted_at;
