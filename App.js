// MoneyTrack — file unico per la build EAS (tutto il codice dell'app in un solo file,
// così il progetto si carica su GitHub dal telefono senza creare cartelle).
// Ispirata a Money-Bot (github.com/cenoff/Money-Bot, MIT). Dati: SQLite locale sul telefono.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SQLite from 'expo-sqlite';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { DarkTheme, NavigationContainer, useFocusEffect } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

/* ====================== src/theme.js ====================== */
// Tema dell'app: palette scura "inchiostro tecnico" + cifre monospazio per gli importi.
// I colori hanno un significato fisso: verde = entrate, rosso = uscite, oro = salvadanaio.

const colors = {
  bg: '#0E141F',         // sfondo generale
  surface: '#151F2F',    // card
  surfaceAlt: '#1C2A40', // input, chip, elementi in rilievo
  line: '#263650',       // bordi
  lineSoft: '#1B2942',   // bordi tenui / barre vuote dei grafici
  text: '#EAF0F9',
  textDim: '#8DA0BC',
  textFaint: '#5E7292',
  income: '#3DDC97',     // entrate
  expense: '#FF7B7B',    // uscite
  saving: '#FFC94D',     // salvadanaio
  accent: '#6FA8FF',     // azioni / elementi interattivi
  danger: '#FF6161',
};

// Font monospazio per gli importi: dà l'effetto "registro contabile"
const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

// Stile card riutilizzabile
const card = {
  backgroundColor: colors.surface,
  borderColor: colors.line,
  borderWidth: 1,
  borderRadius: 14,
  padding: 16,
};

/* ====================== src/constants/categories.js ====================== */
// Categorie di spesa/entrata, ispirate alle 13 categorie di Money-Bot
// ma adattate all'italiano e ampliate con le categorie di entrata.

const TYPES = {
  EXPENSE: 'expense',
  INCOME: 'income',
  SAVING: 'saving',
};

const TYPE_LABELS = {
  expense: 'Uscita',
  income: 'Entrata',
  saving: 'Risparmio',
};

const EXPENSE_CATEGORIES = [
  { id: 'spesa', label: 'Spesa', emoji: '🛒', color: '#F97316' },
  { id: 'ristoranti', label: 'Bar e ristoranti', emoji: '🍕', color: '#FB7185' },
  { id: 'trasporti', label: 'Trasporti', emoji: '🚗', color: '#60A5FA' },
  { id: 'casa', label: 'Casa e affitto', emoji: '🏠', color: '#34D399' },
  { id: 'bollette', label: 'Bollette', emoji: '💡', color: '#FBBF24' },
  { id: 'abbonamenti', label: 'Abbonamenti', emoji: '🔁', color: '#A78BFA' },
  { id: 'svago', label: 'Svago', emoji: '🎉', color: '#F472B6' },
  { id: 'abbigliamento', label: 'Abbigliamento', emoji: '👕', color: '#38BDF8' },
  { id: 'elettronica', label: 'Elettronica', emoji: '🖥️', color: '#818CF8' },
  { id: 'salute', label: 'Salute', emoji: '💊', color: '#4ADE80' },
  { id: 'cura', label: 'Cura personale', emoji: '💅', color: '#E879F9' },
  { id: 'formazione', label: 'Formazione', emoji: '📚', color: '#2DD4BF' },
  { id: 'regali', label: 'Regali', emoji: '🎁', color: '#FB923C' },
  { id: 'tasse', label: 'Tasse e contributi', emoji: '🏛️', color: '#94A3B8' },
  { id: 'altro_uscite', label: 'Altro', emoji: '📦', color: '#9CA3AF' },
];

const INCOME_CATEGORIES = [
  { id: 'fatture', label: 'Fatture e compensi', emoji: '💼', color: '#3DDC97' },
  { id: 'stipendio', label: 'Stipendio', emoji: '💶', color: '#4ADE80' },
  { id: 'rimborsi', label: 'Rimborsi', emoji: '↩️', color: '#38BDF8' },
  { id: 'interessi', label: 'Interessi', emoji: '🏦', color: '#818CF8' },
  { id: 'regali_ricevuti', label: 'Regali ricevuti', emoji: '🎁', color: '#FB923C' },
  { id: 'altro_entrate', label: 'Altro', emoji: '📦', color: '#9CA3AF' },
];

// Il "salvadanaio" replica la funzione Savings di Money-Bot:
// registrare i soldi che NON hai speso (acquisti evitati).
const SAVING_CATEGORY = {
  id: 'salvadanaio',
  label: 'Salvadanaio',
  emoji: '🐷',
  color: '#FFC94D',
};

const ALL = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, SAVING_CATEGORY];
const BY_ID = Object.fromEntries(ALL.map((c) => [c.id, c]));

function getCategory(id) {
  return BY_ID[id] || { id, label: id, emoji: '📦', color: '#9CA3AF' };
}

function categoriesForType(type) {
  if (type === TYPES.EXPENSE) return EXPENSE_CATEGORIES;
  if (type === TYPES.INCOME) return INCOME_CATEGORIES;
  return [SAVING_CATEGORY];
}

/* ====================== src/utils/format.js ====================== */
// Utility per date e importi in formato italiano.
// Le date sono salvate come stringhe 'YYYY-MM-DD' (ordinabili alfabeticamente),
// i mesi come 'YYYY-MM'. Tutto in ora locale, senza problemi di fuso orario.

const MONTHS_IT = [
  'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre',
];

const MONTHS_SHORT_IT = [
  'Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu',
  'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic',
];

const pad2 = (n) => String(n).padStart(2, '0');

// ---- Date ----

function dateToIso(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function todayIso() {
  return dateToIso(new Date());
}

function isoToDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDaysIso(iso, days) {
  const d = isoToDate(iso);
  d.setDate(d.getDate() + days);
  return dateToIso(d);
}

function formatDateIt(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

// 'Oggi', 'Ieri' oppure '14 Lug' (con anno se diverso da quello corrente)
function formatDateHuman(iso) {
  const today = todayIso();
  if (iso === today) return 'Oggi';
  if (iso === addDaysIso(today, -1)) return 'Ieri';
  const [y, m, d] = iso.split('-').map(Number);
  const yearNow = new Date().getFullYear();
  return `${d} ${MONTHS_SHORT_IT[m - 1]}${y !== yearNow ? ` ${y}` : ''}`;
}

// ---- Mesi (formato 'YYYY-MM') ----

function currentYm() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function ymOf(iso) {
  return iso.slice(0, 7);
}

function yearOfYm(ym) {
  return ym.slice(0, 4);
}

function prevYm(ym) {
  let [y, m] = ym.split('-').map(Number);
  m -= 1;
  if (m === 0) { m = 12; y -= 1; }
  return `${y}-${pad2(m)}`;
}

function nextYm(ym) {
  let [y, m] = ym.split('-').map(Number);
  m += 1;
  if (m === 13) { m = 1; y += 1; }
  return `${y}-${pad2(m)}`;
}

function ymLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS_IT[m - 1]} ${y}`;
}

function ymShortLabel(ym) {
  const [, m] = ym.split('-').map(Number);
  return MONTHS_SHORT_IT[m - 1];
}

// ---- Importi ----

// Accetta "12,50", "12.50", "1.234,56": restituisce un numero > 0 oppure null
function parseAmount(str) {
  if (str == null) return null;
  let s = String(str).trim().replace(/[\s€]/g, '');
  if (!s) return null;
  if (s.includes(',')) {
    // stile italiano: il punto è separatore delle migliaia
    s = s.replace(/\./g, '').replace(',', '.');
  }
  const n = Number(s);
  if (!isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

// 1234.5 -> "1.234,50 €"
function formatEuro(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const [int, dec] = abs.toFixed(2).split('.');
  const intFmt = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${intFmt},${dec} €`;
}

/* ====================== src/utils/events.js ====================== */
// Mini "event bus": quando il database cambia (nuovo movimento, cancellazione,
// rinnovo abbonamenti...) tutte le schermate in ascolto si ricaricano da sole.

const listeners = new Set();

function onDataChanged(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn); // funzione di cleanup per useEffect
}

function emitDataChanged() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      // un listener rotto non deve bloccare gli altri
    }
  });
}

/* ====================== src/db/database.js ====================== */
// Livello dati: SQLite locale sul telefono (come Money-Bot usa SQLite sul server).
// Usa l'API moderna di expo-sqlite (SDK 51+): openDatabaseAsync / runAsync / getAllAsync.


let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('moneytrack.db');
  }
  return dbPromise;
}

// Chiamata all'avvio dell'app: crea le tabelle e fa il "catch-up" degli abbonamenti.
async function initDatabase() {
  const db = await getDb();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,              -- 'expense' | 'income' | 'saving'
      category TEXT NOT NULL,          -- id categoria (vedi constants/categories.js)
      amount REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL               -- 'YYYY-MM-DD'
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      amount REAL NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_renewal TEXT NOT NULL,      -- 'YYYY-MM' dell'ultimo addebito registrato
      created_at TEXT NOT NULL         -- 'YYYY-MM-DD'
    );

    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions(type);
  `);
  await renewDueSubscriptions();
}

// ---------- Movimenti ----------

async function addTransaction({ type, category, amount, note = '', date }) {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO transactions (type, category, amount, note, date) VALUES (?, ?, ?, ?, ?)',
    [type, category, amount, note, date || todayIso()]
  );
  emitDataChanged();
}

async function deleteTransaction(id) {
  const db = await getDb();
  await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
  emitDataChanged();
}

async function getRecentTransactions(limit = 8) {
  const db = await getDb();
  return db.getAllAsync(
    'SELECT * FROM transactions ORDER BY date DESC, id DESC LIMIT ?',
    [limit]
  );
}

// Storico con ricerca testuale e filtro per tipo
async function getTransactions({ search = '', type = 'all' } = {}) {
  const db = await getDb();
  let sql = 'SELECT * FROM transactions';
  const where = [];
  const params = [];
  if (type !== 'all') {
    where.push('type = ?');
    params.push(type);
  }
  if (search) {
    where.push('(note LIKE ? OR category LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY date DESC, id DESC';
  return db.getAllAsync(sql, params);
}

// Movimenti per l'export CSV (tutto lo storico o solo il mese corrente)
async function getTransactionsForExport(allTime) {
  const db = await getDb();
  if (allTime) {
    return db.getAllAsync('SELECT * FROM transactions ORDER BY date ASC, id ASC');
  }
  return db.getAllAsync(
    'SELECT * FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date ASC, id ASC',
    [currentYm()]
  );
}

// ---------- Statistiche ----------

// Totali di un mese: { income, expense, saving }
async function getMonthTotals(ym) {
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT type, SUM(amount) AS total
     FROM transactions
     WHERE substr(date, 1, 7) = ?
     GROUP BY type`,
    [ym]
  );
  const out = { income: 0, expense: 0, saving: 0 };
  for (const r of rows) out[r.type] = r.total || 0;
  return out;
}

// Ripartizione per categoria di un mese (per le barre colorate, come il grafico di Money-Bot)
async function getCategoryBreakdown(ym, type) {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT category, SUM(amount) AS total
     FROM transactions
     WHERE substr(date, 1, 7) = ? AND type = ?
     GROUP BY category
     ORDER BY total DESC`,
    [ym, type]
  );
}

// Entrate/uscite degli ultimi N mesi (mese corrente incluso), per il grafico ad andamento
async function getLastMonthsTotals(n = 6) {
  const db = await getDb();
  const yms = [currentYm()];
  while (yms.length < n) {
    const [y, m] = yms[0].split('-').map(Number);
    const mm = m - 1 === 0 ? 12 : m - 1;
    const yy = m - 1 === 0 ? y - 1 : y;
    yms.unshift(`${yy}-${String(mm).padStart(2, '0')}`);
  }
  const earliest = `${yms[0]}-01`;
  const rows = await db.getAllAsync(
    `SELECT substr(date, 1, 7) AS ym, type, SUM(amount) AS total
     FROM transactions
     WHERE date >= ? AND type IN ('income', 'expense')
     GROUP BY ym, type`,
    [earliest]
  );
  const map = {};
  for (const r of rows) {
    if (!map[r.ym]) map[r.ym] = { income: 0, expense: 0 };
    map[r.ym][r.type] = r.total || 0;
  }
  return yms.map((ym) => ({
    ym,
    income: map[ym]?.income || 0,
    expense: map[ym]?.expense || 0,
  }));
}

// Totali di un intero anno (come get_year_expenses di Money-Bot, ma per tutti i tipi)
async function getYearTotals(year) {
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT type, SUM(amount) AS total
     FROM transactions
     WHERE substr(date, 1, 4) = ?
     GROUP BY type`,
    [String(year)]
  );
  const out = { income: 0, expense: 0, saving: 0 };
  for (const r of rows) out[r.type] = r.total || 0;
  return out;
}

// ---------- Abbonamenti ----------

async function getSubscriptions() {
  const db = await getDb();
  return db.getAllAsync(
    'SELECT * FROM subscriptions ORDER BY is_active DESC, name COLLATE NOCASE ASC'
  );
}

// Nuovo abbonamento: come Money-Bot, il primo addebito parte subito (mese corrente)
async function addSubscription(name, amount) {
  const db = await getDb();
  const ym = currentYm();
  await db.runAsync(
    'INSERT INTO subscriptions (name, amount, is_active, last_renewal, created_at) VALUES (?, ?, 1, ?, ?)',
    [name, amount, ym, todayIso()]
  );
  await db.runAsync(
    'INSERT INTO transactions (type, category, amount, note, date) VALUES (?, ?, ?, ?, ?)',
    ['expense', 'abbonamenti', amount, name, todayIso()]
  );
  emitDataChanged();
}

// Pausa / riattivazione. Alla riattivazione, se il mese corrente non è ancora stato
// addebitato, viene registrato subito (stessa logica di enable_month_subscription).
async function setSubscriptionActive(id, active) {
  const db = await getDb();
  if (active) {
    const sub = await db.getFirstAsync('SELECT * FROM subscriptions WHERE id = ?', [id]);
    if (!sub) return;
    const ym = currentYm();
    if (sub.last_renewal < ym) {
      await db.runAsync(
        'INSERT INTO transactions (type, category, amount, note, date) VALUES (?, ?, ?, ?, ?)',
        ['expense', 'abbonamenti', sub.amount, sub.name, todayIso()]
      );
    }
    await db.runAsync(
      'UPDATE subscriptions SET is_active = 1, last_renewal = ? WHERE id = ?',
      [ym, id]
    );
  } else {
    await db.runAsync('UPDATE subscriptions SET is_active = 0 WHERE id = ?', [id]);
  }
  emitDataChanged();
}

async function deleteSubscription(id) {
  const db = await getDb();
  await db.runAsync('DELETE FROM subscriptions WHERE id = ?', [id]);
  emitDataChanged();
}

// Rinnovo automatico: Money-Bot usa uno scheduler sul server che gira il 1° del mese;
// un'app mobile non ha un server, quindi il controllo avviene a ogni apertura.
// Se sono passati uno o più mesi dall'ultimo addebito, vengono registrati tutti
// gli addebiti mancanti (datati il 1° di ciascun mese).
async function renewDueSubscriptions() {
  const db = await getDb();
  const nowYm = currentYm();
  const due = await db.getAllAsync(
    'SELECT * FROM subscriptions WHERE is_active = 1 AND last_renewal < ?',
    [nowYm]
  );
  for (const sub of due) {
    let ym = sub.last_renewal;
    while (ym < nowYm) {
      ym = nextYm(ym);
      await db.runAsync(
        'INSERT INTO transactions (type, category, amount, note, date) VALUES (?, ?, ?, ?, ?)',
        ['expense', 'abbonamenti', sub.amount, `${sub.name} (rinnovo automatico)`, `${ym}-01`]
      );
    }
    await db.runAsync('UPDATE subscriptions SET last_renewal = ? WHERE id = ?', [nowYm, sub.id]);
  }
  if (due.length) emitDataChanged();
}

/* ====================== src/utils/csv.js ====================== */
// Export CSV (l'equivalente dei report XLSX di Money-Bot).
// Il file usa il punto e virgola come separatore e la virgola per i decimali:
// così Excel in italiano lo apre già diviso in colonne, senza importazioni manuali.
// Richiede Expo SDK 54+ (nuova API File di expo-file-system).


// Pulisce i testi liberi da caratteri che romperebbero il CSV
function clean(s) {
  return String(s ?? '').replace(/[;\r\n]+/g, ' ').trim();
}

async function exportTransactionsCsv(rows, filename) {
  try {
    const header = 'Data;Tipo;Categoria;Importo (EUR);Note';
    const lines = rows.map((r) =>
      [
        formatDateIt(r.date),
        TYPE_LABELS[r.type] || r.type,
        clean(getCategory(r.category).label),
        Number(r.amount).toFixed(2).replace('.', ','),
        clean(r.note),
      ].join(';')
    );
    // \uFEFF = BOM UTF-8: fa visualizzare correttamente le lettere accentate in Excel
    const csv = '\uFEFF' + [header, ...lines].join('\r\n');

    const file = new File(Paths.cache, filename);
    if (file.exists) file.delete();
    file.create();
    file.write(csv);

    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Condivisione non disponibile', `File salvato in:\n${file.uri}`);
      return;
    }
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/csv',
      dialogTitle: 'Esporta movimenti',
    });
  } catch (e) {
    Alert.alert("Errore durante l'esportazione", String(e?.message || e));
  }
}

/* ====================== src/components/ui.js ====================== */
// Componenti UI condivisi: Screen (sfondo + safe area), Header, Chip, FAB, TransactionItem.


// ---- Screen: contenitore base di ogni schermata ----
function Screen({ children, style }) {
  return (
    <SafeAreaView edges={['top']} style={[stylesUi.screen, style]}>
      {children}
    </SafeAreaView>
  );
}

// ---- Header di schermata ----
function Header({ title, subtitle, right }) {
  return (
    <View style={stylesUi.header}>
      <View style={{ flex: 1 }}>
        <Text style={stylesUi.headerTitle}>{title}</Text>
        {subtitle ? <Text style={stylesUi.headerSubtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

// ---- Chip: filtro / selettore a pillola ----
function Chip({ label, active, onPress, color = colors.accent }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        stylesUi.chip,
        active && { backgroundColor: `${color}22`, borderColor: color },
      ]}
    >
      <Text style={[stylesUi.chipText, active && { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

// ---- FAB: pulsante "+" per aggiungere un movimento ----
function FAB({ onPress }) {
  return (
    <TouchableOpacity style={stylesUi.fab} onPress={onPress} activeOpacity={0.85}>
      <Text style={stylesUi.fabText}>+</Text>
    </TouchableOpacity>
  );
}

// ---- Riga di un movimento (spesa / entrata / risparmio) ----
const SIGN = { expense: '-', income: '+', saving: '+' };
const AMOUNT_COLOR = {
  expense: colors.expense,
  income: colors.income,
  saving: colors.saving,
};

function TransactionItem({ tx, onLongPress }) {
  const cat = getCategory(tx.category);
  const hasNote = !!(tx.note && tx.note.trim());
  const title = hasNote ? tx.note : cat.label;
  const subtitle = hasNote
    ? `${cat.label} · ${formatDateHuman(tx.date)}`
    : formatDateHuman(tx.date);
  return (
    <TouchableOpacity
      style={stylesUi.txRow}
      onLongPress={onLongPress}
      delayLongPress={350}
      activeOpacity={0.7}
    >
      <View style={[stylesUi.txEmojiWrap, { backgroundColor: `${cat.color}22` }]}>
        <Text style={stylesUi.txEmoji}>{cat.emoji}</Text>
      </View>
      <View style={stylesUi.txMid}>
        <Text style={stylesUi.txTitle} numberOfLines={1}>{title}</Text>
        <Text style={stylesUi.txSub} numberOfLines={1}>{subtitle}</Text>
      </View>
      <Text style={[stylesUi.txAmount, { color: AMOUNT_COLOR[tx.type] || colors.text }]}>
        {SIGN[tx.type] || ''}{formatEuro(tx.amount)}
      </Text>
    </TouchableOpacity>
  );
}

const stylesUi = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  headerTitle: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: colors.textDim,
    fontSize: 13,
    marginTop: 2,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceAlt,
  },
  chipText: {
    color: colors.textDim,
    fontSize: 13,
    fontWeight: '600',
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabText: {
    color: '#0B1220',
    fontSize: 32,
    fontWeight: '600',
    lineHeight: 36,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  txEmojiWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  txEmoji: {
    fontSize: 20,
  },
  txMid: {
    flex: 1,
    marginRight: 10,
  },
  txTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  txSub: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: 2,
  },
  txAmount: {
    fontSize: 15,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
});

/* ====================== src/components/AddTransactionModal.js ====================== */
// Scheda "Nuovo movimento": tipo (uscita/entrata/risparmio), importo,
// categoria a griglia di emoji (come la tastiera di Money-Bot), nota e data.


const TYPE_OPTIONS = [
  { id: TYPES.EXPENSE, label: 'Uscita', color: colors.expense },
  { id: TYPES.INCOME, label: 'Entrata', color: colors.income },
  { id: TYPES.SAVING, label: 'Risparmio', color: colors.saving },
];

function AddTransactionModal({ visible, onClose }) {
  const [type, setType] = useState(TYPES.EXPENSE);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState(null);
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayIso());

  // Reset dei campi ogni volta che la scheda viene aperta
  useEffect(() => {
    if (visible) {
      setType(TYPES.EXPENSE);
      setAmount('');
      setCategoryId(null);
      setNote('');
      setDate(todayIso());
    }
  }, [visible]);

  // Cambiando tipo, la categoria selezionata non è più valida
  useEffect(() => {
    setCategoryId(null);
  }, [type]);

  const categories = categoriesForType(type);
  const effectiveCategory = type === TYPES.SAVING ? SAVING_CATEGORY.id : categoryId;

  async function save() {
    const value = parseAmount(amount);
    if (!value) {
      Alert.alert('Importo non valido', 'Inserisci un importo maggiore di zero, ad esempio 12,50.');
      return;
    }
    if (!effectiveCategory) {
      Alert.alert('Manca la categoria', 'Seleziona la categoria del movimento.');
      return;
    }
    await addTransaction({
      type,
      category: effectiveCategory,
      amount: value,
      note: note.trim(),
      date,
    });
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={stylesAddTx.backdrop}>
        {/* toccando la zona scura sopra la scheda, si chiude */}
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={stylesAddTx.sheet}>
            <View style={stylesAddTx.handle} />
            <View style={stylesAddTx.sheetHeader}>
              <Text style={stylesAddTx.sheetTitle}>Nuovo movimento</Text>
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={stylesAddTx.close}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Tipo */}
              <View style={stylesAddTx.segment}>
                {TYPE_OPTIONS.map((opt) => {
                  const active = type === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        stylesAddTx.segmentItem,
                        active && { backgroundColor: `${opt.color}22`, borderColor: opt.color },
                      ]}
                      onPress={() => setType(opt.id)}
                    >
                      <Text style={[stylesAddTx.segmentText, active && { color: opt.color }]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Importo */}
              <View style={stylesAddTx.amountRow}>
                <TextInput
                  style={stylesAddTx.amountInput}
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="0,00"
                  placeholderTextColor={colors.textFaint}
                  keyboardType="decimal-pad"
                  autoFocus
                />
                <Text style={stylesAddTx.amountCurrency}>€</Text>
              </View>

              {/* Categoria (per il salvadanaio non serve) */}
              {type === TYPES.SAVING ? (
                <View style={stylesAddTx.savingHint}>
                  <Text style={stylesAddTx.savingHintText}>
                    🐷 Il salvadanaio registra i soldi che NON hai speso: un acquisto
                    evitato, uno sconto ottenuto. Un piccolo trucco psicologico che funziona.
                  </Text>
                </View>
              ) : (
                <View>
                  <Text style={stylesAddTx.sectionLabel}>Categoria</Text>
                  <View style={stylesAddTx.catGrid}>
                    {categories.map((cat) => {
                      const active = categoryId === cat.id;
                      return (
                        <TouchableOpacity
                          key={cat.id}
                          style={[
                            stylesAddTx.catChip,
                            active && { backgroundColor: `${cat.color}22`, borderColor: cat.color },
                          ]}
                          onPress={() => setCategoryId(cat.id)}
                        >
                          <Text style={stylesAddTx.catEmoji}>{cat.emoji}</Text>
                          <Text style={[stylesAddTx.catLabel, active && { color: colors.text }]}>
                            {cat.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Nota */}
              <Text style={stylesAddTx.sectionLabel}>Nota (facoltativa)</Text>
              <TextInput
                style={stylesAddTx.noteInput}
                value={note}
                onChangeText={setNote}
                placeholder='Es. "Cena con Marco", "Fattura n. 12"'
                placeholderTextColor={colors.textFaint}
              />

              {/* Data */}
              <Text style={stylesAddTx.sectionLabel}>Data</Text>
              <View style={stylesAddTx.dateRow}>
                <TouchableOpacity style={stylesAddTx.dateArrow} onPress={() => setDate(addDaysIso(date, -1))}>
                  <Text style={stylesAddTx.dateArrowText}>◀</Text>
                </TouchableOpacity>
                <View style={stylesAddTx.dateCenter}>
                  <Text style={stylesAddTx.dateMain}>{formatDateHuman(date)}</Text>
                  <Text style={stylesAddTx.dateSub}>{formatDateIt(date)}</Text>
                </View>
                <TouchableOpacity style={stylesAddTx.dateArrow} onPress={() => setDate(addDaysIso(date, 1))}>
                  <Text style={stylesAddTx.dateArrowText}>▶</Text>
                </TouchableOpacity>
              </View>
              <View style={stylesAddTx.dateQuickRow}>
                <TouchableOpacity style={stylesAddTx.dateQuick} onPress={() => setDate(todayIso())}>
                  <Text style={stylesAddTx.dateQuickText}>Oggi</Text>
                </TouchableOpacity>
                <TouchableOpacity style={stylesAddTx.dateQuick} onPress={() => setDate(addDaysIso(todayIso(), -1))}>
                  <Text style={stylesAddTx.dateQuickText}>Ieri</Text>
                </TouchableOpacity>
              </View>

              {/* Salva */}
              <TouchableOpacity style={stylesAddTx.saveBtn} onPress={save} activeOpacity={0.85}>
                <Text style={stylesAddTx.saveBtnText}>Salva movimento</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const stylesAddTx = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 16,
    paddingBottom: 28,
    maxHeight: '92%',
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.line,
    marginTop: 10,
    marginBottom: 6,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '700',
  },
  close: {
    color: colors.textDim,
    fontSize: 18,
    padding: 4,
  },
  segment: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
  },
  segmentText: {
    color: colors.textDim,
    fontWeight: '700',
    fontSize: 14,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  amountInput: {
    color: colors.text,
    fontSize: 40,
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
    minWidth: 130,
    textAlign: 'right',
    paddingVertical: 4,
  },
  amountCurrency: {
    color: colors.textDim,
    fontSize: 28,
    marginLeft: 8,
  },
  sectionLabel: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginTop: 4,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceAlt,
  },
  catEmoji: {
    fontSize: 15,
  },
  catLabel: {
    color: colors.textDim,
    fontSize: 13,
    fontWeight: '600',
  },
  savingHint: {
    backgroundColor: `${colors.saving}14`,
    borderColor: `${colors.saving}55`,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  savingHintText: {
    color: colors.textDim,
    fontSize: 13,
    lineHeight: 19,
  },
  noteInput: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 14,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  dateArrow: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateArrowText: {
    color: colors.accent,
    fontSize: 14,
  },
  dateCenter: {
    flex: 1,
    alignItems: 'center',
  },
  dateMain: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  dateSub: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: 2,
  },
  dateQuickRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  dateQuick: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceAlt,
  },
  dateQuickText: {
    color: colors.textDim,
    fontSize: 13,
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 6,
  },
  saveBtnText: {
    color: '#0B1220',
    fontSize: 16,
    fontWeight: '800',
  },
});

/* ====================== src/screens/HomeScreen.js ====================== */
// Home: saldo del mese in una card in stile "cartiglio da tavola tecnica"
// (doppio bordo, etichette maiuscole, cifre monospazio), salvadanaio
// e ultimi movimenti registrati.


function HomeScreen() {
  const [totals, setTotals] = useState({ income: 0, expense: 0, saving: 0 });
  const [yearSaving, setYearSaving] = useState(0);
  const [recent, setRecent] = useState([]);
  const [modalVisible, setModalVisible] = useState(false);

  const ym = currentYm();
  const year = new Date().getFullYear();

  const load = useCallback(async () => {
    const [monthTotals, yearTotals, recentTx] = await Promise.all([
      getMonthTotals(ym),
      getYearTotals(year),
      getRecentTransactions(8),
    ]);
    setTotals(monthTotals);
    setYearSaving(yearTotals.saving);
    setRecent(recentTx);
  }, [ym, year]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => onDataChanged(load), [load]);

  const balance = totals.income - totals.expense;
  const balanceColor =
    balance > 0 ? colors.income : balance < 0 ? colors.expense : colors.text;

  function confirmDelete(tx) {
    Alert.alert('Eliminare questo movimento?', 'L\u2019operazione non si può annullare.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Elimina', style: 'destructive', onPress: () => deleteTransaction(tx.id) },
    ]);
  }

  return (
    <Screen>
      <Header title="MoneyTrack" subtitle="Le tue spese e i tuoi guadagni" />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Card saldo, in stile cartiglio */}
        <View style={stylesHome.blockOuter}>
          <View style={stylesHome.blockInner}>
            <View style={stylesHome.blockTopRow}>
              <Text style={stylesHome.blockLabel}>Saldo del mese</Text>
              <Text style={stylesHome.blockLabel}>{ymLabel(ym)}</Text>
            </View>
            <View style={stylesHome.hairline} />
            <Text style={[stylesHome.balance, { color: balanceColor }]}>
              {formatEuro(balance)}
            </Text>
            <View style={stylesHome.hairline} />
            <View style={stylesHome.blockBottomRow}>
              <View style={stylesHome.blockCol}>
                <Text style={stylesHome.blockColLabel}>▲ Entrate</Text>
                <Text style={[stylesHome.blockColValue, { color: colors.income }]}>
                  {formatEuro(totals.income)}
                </Text>
              </View>
              <View style={stylesHome.vline} />
              <View style={stylesHome.blockCol}>
                <Text style={stylesHome.blockColLabel}>▼ Uscite</Text>
                <Text style={[stylesHome.blockColValue, { color: colors.expense }]}>
                  {formatEuro(totals.expense)}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Salvadanaio */}
        <View style={[card, stylesHome.pigCard]}>
          <Text style={stylesHome.pigEmoji}>🐷</Text>
          <View style={{ flex: 1 }}>
            <Text style={stylesHome.pigTitle}>Salvadanaio</Text>
            <Text style={stylesHome.pigSub}>Soldi non spesi</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={stylesHome.pigMonth}>{formatEuro(totals.saving)}</Text>
            <Text style={stylesHome.pigYear}>Anno: {formatEuro(yearSaving)}</Text>
          </View>
        </View>
        {totals.saving === 0 && yearSaving === 0 ? (
          <Text style={stylesHome.pigHint}>
            Hai rinunciato a un acquisto? Registralo come "Risparmio" con il pulsante + e
            guarda crescere il salvadanaio.
          </Text>
        ) : null}

        {/* Ultimi movimenti */}
        <Text style={stylesHome.sectionTitle}>Movimenti recenti</Text>
        {recent.length === 0 ? (
          <View style={stylesHome.emptyBox}>
            <Text style={stylesHome.emptyText}>
              Nessun movimento registrato. Tocca + per aggiungere il primo.
            </Text>
          </View>
        ) : (
          recent.map((tx) => (
            <TransactionItem key={tx.id} tx={tx} onLongPress={() => confirmDelete(tx)} />
          ))
        )}
        {recent.length > 0 ? (
          <Text style={stylesHome.deleteHint}>
            Tieni premuto un movimento per eliminarlo. Lo storico completo è nella scheda
            Storico.
          </Text>
        ) : null}
      </ScrollView>

      <FAB onPress={() => setModalVisible(true)} />
      <AddTransactionModal visible={modalVisible} onClose={() => setModalVisible(false)} />
    </Screen>
  );
}

const stylesHome = StyleSheet.create({
  // "cartiglio": doppio bordo come nelle squadrature delle tavole tecniche
  blockOuter: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    padding: 5,
    marginBottom: 14,
  },
  blockInner: {
    borderWidth: 1,
    borderColor: colors.lineSoft,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  blockTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  blockLabel: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  hairline: {
    height: 1,
    backgroundColor: colors.lineSoft,
  },
  balance: {
    fontSize: 36,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    paddingVertical: 14,
  },
  blockBottomRow: {
    flexDirection: 'row',
    paddingTop: 10,
  },
  blockCol: {
    flex: 1,
    alignItems: 'center',
  },
  vline: {
    width: 1,
    backgroundColor: colors.lineSoft,
  },
  blockColLabel: {
    color: colors.textFaint,
    fontSize: 12,
    marginBottom: 3,
  },
  blockColValue: {
    fontSize: 15,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
  pigCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  pigEmoji: {
    fontSize: 28,
  },
  pigTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  pigSub: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: 2,
  },
  pigMonth: {
    color: colors.saving,
    fontSize: 17,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
  pigYear: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: 2,
  },
  pigHint: {
    color: colors.textFaint,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    marginTop: 14,
    marginBottom: 6,
  },
  emptyBox: {
    borderWidth: 1,
    borderColor: colors.line,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: colors.textFaint,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  deleteHint: {
    color: colors.textFaint,
    fontSize: 11,
    marginTop: 8,
    paddingHorizontal: 4,
  },
});

/* ====================== src/screens/StatsScreen.js ====================== */
// Statistiche: la versione in-app dei grafici matplotlib di Money-Bot.
// Barre colorate per categoria, andamento degli ultimi 6 mesi e totali dell'anno.


function StatsScreen() {
  const [ym, setYm] = useState(currentYm());
  const [view, setView] = useState('expense'); // 'expense' | 'income'
  const [totals, setTotals] = useState({ income: 0, expense: 0, saving: 0 });
  const [breakdown, setBreakdown] = useState([]);
  const [months, setMonths] = useState([]);
  const [yearTotals, setYearTotals] = useState({ income: 0, expense: 0, saving: 0 });

  const load = useCallback(async () => {
    const [t, b, m, y] = await Promise.all([
      getMonthTotals(ym),
      getCategoryBreakdown(ym, view),
      getLastMonthsTotals(6),
      getYearTotals(yearOfYm(ym)),
    ]);
    setTotals(t);
    setBreakdown(b);
    setMonths(m);
    setYearTotals(y);
  }, [ym, view]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => onDataChanged(load), [load]);

  const isCurrentMonth = ym === currentYm();
  const balance = totals.income - totals.expense;
  const sum = breakdown.reduce((acc, r) => acc + r.total, 0);
  const max = breakdown.length ? breakdown[0].total : 0;
  const chartMax = Math.max(1, ...months.map((m) => Math.max(m.income, m.expense)));

  return (
    <Screen>
      <Header title="Statistiche" subtitle="Dove vanno (e da dove arrivano) i tuoi soldi" />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Navigazione mese */}
        <View style={stylesStats.monthNav}>
          <TouchableOpacity style={stylesStats.monthArrow} onPress={() => setYm(prevYm(ym))}>
            <Text style={stylesStats.monthArrowText}>◀</Text>
          </TouchableOpacity>
          <Text style={stylesStats.monthLabel}>{ymLabel(ym)}</Text>
          <TouchableOpacity
            style={[stylesStats.monthArrow, isCurrentMonth && { opacity: 0.25 }]}
            disabled={isCurrentMonth}
            onPress={() => setYm(nextYm(ym))}
          >
            <Text style={stylesStats.monthArrowText}>▶</Text>
          </TouchableOpacity>
        </View>

        {/* Totali del mese */}
        <View style={[card, stylesStats.totalsCard]}>
          <View style={stylesStats.totalsCol}>
            <Text style={stylesStats.totalsLabel}>Entrate</Text>
            <Text style={[stylesStats.totalsValue, { color: colors.income }]}>
              {formatEuro(totals.income)}
            </Text>
          </View>
          <View style={stylesStats.totalsCol}>
            <Text style={stylesStats.totalsLabel}>Uscite</Text>
            <Text style={[stylesStats.totalsValue, { color: colors.expense }]}>
              {formatEuro(totals.expense)}
            </Text>
          </View>
          <View style={stylesStats.totalsCol}>
            <Text style={stylesStats.totalsLabel}>Saldo</Text>
            <Text
              style={[
                stylesStats.totalsValue,
                { color: balance >= 0 ? colors.income : colors.expense },
              ]}
            >
              {formatEuro(balance)}
            </Text>
          </View>
        </View>

        {/* Ripartizione per categoria */}
        <View style={stylesStats.viewToggle}>
          <Chip
            label="Uscite per categoria"
            active={view === 'expense'}
            color={colors.expense}
            onPress={() => setView('expense')}
          />
          <Chip
            label="Entrate"
            active={view === 'income'}
            color={colors.income}
            onPress={() => setView('income')}
          />
        </View>

        <View style={[card, { marginBottom: 14 }]}>
          {breakdown.length === 0 ? (
            <Text style={stylesStats.emptyText}>
              {view === 'expense'
                ? 'Nessuna uscita in questo mese.'
                : 'Nessuna entrata in questo mese.'}
            </Text>
          ) : (
            breakdown.map((row) => {
              const cat = getCategory(row.category);
              const pct = sum > 0 ? Math.round((row.total / sum) * 100) : 0;
              const barPct = max > 0 ? (row.total / max) * 100 : 0;
              return (
                <View key={row.category} style={stylesStats.catRow}>
                  <View style={stylesStats.catHead}>
                    <Text style={stylesStats.catName} numberOfLines={1}>
                      {cat.emoji}  {cat.label}
                    </Text>
                    <Text style={stylesStats.catAmount}>{formatEuro(row.total)}</Text>
                  </View>
                  <View style={stylesStats.barTrack}>
                    <View
                      style={[
                        stylesStats.barFill,
                        { width: `${barPct}%`, backgroundColor: cat.color },
                      ]}
                    />
                  </View>
                  <Text style={stylesStats.catPct}>{pct}% del totale</Text>
                </View>
              );
            })
          )}
        </View>

        {/* Andamento ultimi 6 mesi */}
        <View style={[card, { marginBottom: 14 }]}>
          <View style={stylesStats.trendHead}>
            <Text style={stylesStats.cardTitle}>Ultimi 6 mesi</Text>
            <View style={stylesStats.legend}>
              <View style={[stylesStats.legendDot, { backgroundColor: colors.income }]} />
              <Text style={stylesStats.legendText}>Entrate</Text>
              <View style={[stylesStats.legendDot, { backgroundColor: colors.expense }]} />
              <Text style={stylesStats.legendText}>Uscite</Text>
            </View>
          </View>
          <View style={stylesStats.chartRow}>
            {months.map((m) => {
              const hIncome = m.income > 0 ? 6 + (m.income / chartMax) * 84 : 2;
              const hExpense = m.expense > 0 ? 6 + (m.expense / chartMax) * 84 : 2;
              return (
                <View key={m.ym} style={stylesStats.chartCol}>
                  <View style={stylesStats.chartBars}>
                    <View
                      style={[stylesStats.bar, { height: hIncome, backgroundColor: colors.income }]}
                    />
                    <View
                      style={[stylesStats.bar, { height: hExpense, backgroundColor: colors.expense }]}
                    />
                  </View>
                  <Text style={stylesStats.chartLabel}>{ymShortLabel(m.ym)}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Totali dell'anno */}
        <View style={card}>
          <Text style={stylesStats.cardTitle}>Anno {yearOfYm(ym)}</Text>
          <YearRow label="Entrate totali" value={yearTotals.income} color={colors.income} />
          <YearRow label="Uscite totali" value={yearTotals.expense} color={colors.expense} />
          <YearRow label="Salvadanaio" value={yearTotals.saving} color={colors.saving} />
          <View style={stylesStats.hairline} />
          <YearRow
            label="Saldo dell'anno"
            value={yearTotals.income - yearTotals.expense}
            color={
              yearTotals.income - yearTotals.expense >= 0 ? colors.income : colors.expense
            }
            bold
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

function YearRow({ label, value, color, bold }) {
  return (
    <View style={stylesStats.yearRow}>
      <Text style={[stylesStats.yearLabel, bold && { color: colors.text, fontWeight: '700' }]}>
        {label}
      </Text>
      <Text style={[stylesStats.yearValue, { color }, bold && { fontWeight: '800' }]}>
        {formatEuro(value)}
      </Text>
    </View>
  );
}

const stylesStats = StyleSheet.create({
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  monthArrow: {
    width: 44,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthArrowText: {
    color: colors.accent,
    fontSize: 14,
  },
  monthLabel: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  totalsCard: {
    flexDirection: 'row',
    marginBottom: 14,
  },
  totalsCol: {
    flex: 1,
    alignItems: 'center',
  },
  totalsLabel: {
    color: colors.textFaint,
    fontSize: 12,
    marginBottom: 4,
  },
  totalsValue: {
    fontSize: 14,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
  viewToggle: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  emptyText: {
    color: colors.textFaint,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 8,
  },
  catRow: {
    marginBottom: 14,
  },
  catHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  catName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
    marginRight: 8,
  },
  catAmount: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.lineSoft,
    overflow: 'hidden',
  },
  barFill: {
    height: 8,
    borderRadius: 4,
  },
  catPct: {
    color: colors.textFaint,
    fontSize: 11,
    marginTop: 4,
  },
  trendHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 8,
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    color: colors.textFaint,
    fontSize: 11,
    marginRight: 6,
  },
  chartRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 116,
  },
  chartCol: {
    alignItems: 'center',
    flex: 1,
  },
  chartBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 92,
  },
  bar: {
    width: 9,
    borderRadius: 3,
  },
  chartLabel: {
    color: colors.textFaint,
    fontSize: 11,
    marginTop: 6,
  },
  hairline: {
    height: 1,
    backgroundColor: colors.lineSoft,
    marginVertical: 8,
  },
  yearRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  yearLabel: {
    color: colors.textDim,
    fontSize: 14,
  },
  yearValue: {
    fontSize: 14,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
});

/* ====================== src/screens/SubscriptionsScreen.js ====================== */
// Abbonamenti: la funzione che l'autore di Money-Bot ha creato perché
// dimenticava gli addebiti ricorrenti. Gli abbonamenti attivi vengono
// registrati automaticamente tra le uscite ogni mese.


function SubscriptionsScreen() {
  const [subs, setSubs] = useState([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');

  const load = useCallback(async () => {
    await renewDueSubscriptions(); // catch-up dei mesi arretrati
    setSubs(await getSubscriptions());
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => onDataChanged(() => getSubscriptions().then(setSubs)), []);

  const monthly = subs
    .filter((s) => s.is_active)
    .reduce((acc, s) => acc + s.amount, 0);

  async function save() {
    const value = parseAmount(amount);
    if (!name.trim()) {
      Alert.alert('Manca il nome', 'Scrivi il nome dell\u2019abbonamento, ad esempio "Netflix".');
      return;
    }
    if (!value) {
      Alert.alert('Importo non valido', 'Inserisci l\u2019importo mensile, ad esempio 12,99.');
      return;
    }
    await addSubscription(name.trim(), value);
    setName('');
    setAmount('');
    setModalVisible(false);
  }

  function confirmDelete(sub) {
    Alert.alert(
      `Eliminare "${sub.name}"?`,
      'Gli addebiti già registrati resteranno nello storico.',
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Elimina', style: 'destructive', onPress: () => deleteSubscription(sub.id) },
      ]
    );
  }

  return (
    <Screen>
      <Header title="Abbonamenti" subtitle="Le spese ricorrenti, in automatico" />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Riepilogo costi */}
        <View style={[card, stylesSubs.summary]}>
          <View style={stylesSubs.summaryCol}>
            <Text style={stylesSubs.summaryLabel}>Costo mensile</Text>
            <Text style={stylesSubs.summaryValue}>{formatEuro(monthly)}</Text>
          </View>
          <View style={stylesSubs.vline} />
          <View style={stylesSubs.summaryCol}>
            <Text style={stylesSubs.summaryLabel}>Proiezione annua</Text>
            <Text style={stylesSubs.summaryValue}>{formatEuro(monthly * 12)}</Text>
          </View>
        </View>

        <TouchableOpacity style={stylesSubs.addBtn} onPress={() => setModalVisible(true)}>
          <Text style={stylesSubs.addBtnText}>+ Nuovo abbonamento</Text>
        </TouchableOpacity>

        {/* Elenco */}
        {subs.length === 0 ? (
          <View style={stylesSubs.emptyBox}>
            <Text style={stylesSubs.emptyText}>
              Nessun abbonamento. Aggiungi Netflix, Spotify, la palestra... e smetti di
              dimenticare gli addebiti ricorrenti.
            </Text>
          </View>
        ) : (
          <View style={card}>
            {subs.map((sub, i) => (
              <View key={sub.id}>
                {i > 0 ? <View style={stylesSubs.hairline} /> : null}
                <TouchableOpacity
                  style={stylesSubs.subRow}
                  onLongPress={() => confirmDelete(sub)}
                  delayLongPress={350}
                  activeOpacity={0.7}
                >
                  <View style={[stylesSubs.subInfo, !sub.is_active && { opacity: 0.5 }]}>
                    <Text style={stylesSubs.subName}>{sub.name}</Text>
                    <Text style={stylesSubs.subDetail}>
                      {formatEuro(sub.amount)} al mese · dal {formatDateIt(sub.created_at)}
                      {!sub.is_active ? ' · in pausa' : ''}
                    </Text>
                  </View>
                  <Switch
                    value={!!sub.is_active}
                    onValueChange={(v) => setSubscriptionActive(sub.id, v)}
                    trackColor={{ false: '#33415C', true: '#3D6FD8' }}
                    thumbColor="#FFFFFF"
                  />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        <Text style={stylesSubs.footerNote}>
          Il 1° di ogni mese gli abbonamenti attivi vengono registrati automaticamente tra
          le uscite (categoria Abbonamenti). Se apri l'app più tardi, i mesi arretrati
          vengono recuperati. Tieni premuto un abbonamento per eliminarlo.
        </Text>
      </ScrollView>

      {/* Scheda nuovo abbonamento */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={stylesSubs.backdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setModalVisible(false)} />
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={stylesSubs.sheet}>
              <Text style={stylesSubs.sheetTitle}>Nuovo abbonamento</Text>
              <Text style={stylesSubs.inputLabel}>Nome</Text>
              <TextInput
                style={stylesSubs.input}
                value={name}
                onChangeText={setName}
                placeholder="Es. Netflix"
                placeholderTextColor={colors.textFaint}
                autoFocus
              />
              <Text style={stylesSubs.inputLabel}>Importo mensile</Text>
              <TextInput
                style={stylesSubs.input}
                value={amount}
                onChangeText={setAmount}
                placeholder="Es. 12,99"
                placeholderTextColor={colors.textFaint}
                keyboardType="decimal-pad"
              />
              <TouchableOpacity style={stylesSubs.saveBtn} onPress={save} activeOpacity={0.85}>
                <Text style={stylesSubs.saveBtnText}>Salva abbonamento</Text>
              </TouchableOpacity>
              <Text style={stylesSubs.sheetNote}>
                Il primo addebito viene registrato subito per il mese corrente.
              </Text>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </Screen>
  );
}

const stylesSubs = StyleSheet.create({
  summary: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
  },
  vline: {
    width: 1,
    backgroundColor: colors.lineSoft,
  },
  summaryLabel: {
    color: colors.textFaint,
    fontSize: 12,
    marginBottom: 4,
  },
  summaryValue: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    fontFamily: monoFont,
    fontVariant: ['tabular-nums'],
  },
  addBtn: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 14,
    backgroundColor: `${colors.accent}14`,
  },
  addBtnText: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '700',
  },
  emptyBox: {
    borderWidth: 1,
    borderColor: colors.line,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: colors.textFaint,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  subInfo: {
    flex: 1,
    marginRight: 10,
  },
  subName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  subDetail: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: 2,
  },
  hairline: {
    height: 1,
    backgroundColor: colors.lineSoft,
  },
  footerNote: {
    color: colors.textFaint,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 12,
    paddingHorizontal: 4,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 20,
    paddingBottom: 32,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '700',
    marginBottom: 14,
  },
  inputLabel: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 14,
  },
  saveBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#0B1220',
    fontSize: 16,
    fontWeight: '800',
  },
  sheetNote: {
    color: colors.textFaint,
    fontSize: 11,
    marginTop: 10,
    textAlign: 'center',
  },
});

/* ====================== src/screens/HistoryScreen.js ====================== */
// Storico: elenco completo dei movimenti con ricerca, filtri per tipo
// ed esportazione CSV (mese corrente o tutto, come i due report di Money-Bot).


const FILTERS = [
  { id: 'all', label: 'Tutti', color: colors.accent },
  { id: 'expense', label: 'Uscite', color: colors.expense },
  { id: 'income', label: 'Entrate', color: colors.income },
  { id: 'saving', label: 'Risparmi', color: colors.saving },
];

function HistoryScreen() {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [txs, setTxs] = useState([]);
  const [modalVisible, setModalVisible] = useState(false);

  const load = useCallback(async () => {
    setTxs(await getTransactions({ search, type: typeFilter }));
  }, [search, typeFilter]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => onDataChanged(load), [load]);

  function confirmDelete(tx) {
    Alert.alert('Eliminare questo movimento?', 'L\u2019operazione non si può annullare.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Elimina', style: 'destructive', onPress: () => deleteTransaction(tx.id) },
    ]);
  }

  function askExport() {
    Alert.alert('Esporta in CSV', 'Il file si apre direttamente in Excel.', [
      { text: 'Mese corrente', onPress: () => doExport(false) },
      { text: 'Tutti i movimenti', onPress: () => doExport(true) },
      { text: 'Annulla', style: 'cancel' },
    ]);
  }

  async function doExport(allTime) {
    const rows = await getTransactionsForExport(allTime);
    if (!rows.length) {
      Alert.alert('Niente da esportare', 'Non ci sono movimenti nel periodo scelto.');
      return;
    }
    const filename = allTime
      ? 'MoneyTrack_completo.csv'
      : `MoneyTrack_${currentYm()}.csv`;
    await exportTransactionsCsv(rows, filename);
  }

  // Riga di riepilogo sotto i filtri
  const income = txs.filter((t) => t.type === 'income').reduce((a, t) => a + t.amount, 0);
  const expense = txs.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0);
  const saving = txs.filter((t) => t.type === 'saving').reduce((a, t) => a + t.amount, 0);
  let summary = `${txs.length} movimenti`;
  if (typeFilter === 'expense') summary += ` · Totale ${formatEuro(expense)}`;
  else if (typeFilter === 'income') summary += ` · Totale ${formatEuro(income)}`;
  else if (typeFilter === 'saving') summary += ` · Totale ${formatEuro(saving)}`;
  else summary += ` · Saldo ${formatEuro(income - expense)}`;

  return (
    <Screen>
      <Header
        title="Storico"
        subtitle="Tutti i tuoi movimenti"
        right={
          <TouchableOpacity style={stylesHistory.exportBtn} onPress={askExport} activeOpacity={0.7}>
            <Ionicons name="share-outline" size={16} color={colors.accent} />
            <Text style={stylesHistory.exportText}>Esporta</Text>
          </TouchableOpacity>
        }
      />
      <FlatList
        data={txs}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <TextInput
              style={stylesHistory.search}
              value={search}
              onChangeText={setSearch}
              placeholder="Cerca nelle note o nelle categorie..."
              placeholderTextColor={colors.textFaint}
            />
            <View style={stylesHistory.filters}>
              {FILTERS.map((f) => (
                <Chip
                  key={f.id}
                  label={f.label}
                  color={f.color}
                  active={typeFilter === f.id}
                  onPress={() => setTypeFilter(f.id)}
                />
              ))}
            </View>
            <Text style={stylesHistory.summary}>{summary}</Text>
          </View>
        }
        ListEmptyComponent={
          <View style={stylesHistory.emptyBox}>
            <Text style={stylesHistory.emptyText}>Nessun movimento trovato.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <TransactionItem tx={item} onLongPress={() => confirmDelete(item)} />
        )}
      />
      <FAB onPress={() => setModalVisible(true)} />
      <AddTransactionModal visible={modalVisible} onClose={() => setModalVisible(false)} />
    </Screen>
  );
}

const stylesHistory = StyleSheet.create({
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: `${colors.accent}14`,
  },
  exportText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  search: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 10,
  },
  filters: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  summary: {
    color: colors.textFaint,
    fontSize: 12,
    marginBottom: 8,
  },
  emptyBox: {
    borderWidth: 1,
    borderColor: colors.line,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    marginTop: 8,
  },
  emptyText: {
    color: colors.textFaint,
    fontSize: 13,
  },
});

/* ====================== App.js ====================== */
// Punto di ingresso dell'app: inizializza il database SQLite,
// recupera gli abbonamenti arretrati e monta la navigazione a schede.



const Tab = createBottomTabNavigator();

const ICONS = {
  Home: 'home',
  Statistiche: 'stats-chart',
  Abbonamenti: 'repeat',
  Storico: 'list',
};

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    border: colors.line,
    text: colors.text,
    primary: colors.accent,
  },
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    initDatabase()
      .then(() => setReady(true))
      .catch((e) => setError(String(e?.message || e)));
  }, []);

  if (error) {
    return (
      <View style={stylesApp.splash}>
        <Text style={stylesApp.splashTitle}>MoneyTrack</Text>
        <Text style={stylesApp.errorText}>Errore di avvio del database:{'\n'}{error}</Text>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={stylesApp.splash}>
        <Text style={stylesApp.splashTitle}>MoneyTrack</Text>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <NavigationContainer theme={navTheme}>
        <Tab.Navigator
          screenOptions={({ route }) => ({
            headerShown: false,
            tabBarActiveTintColor: colors.accent,
            tabBarInactiveTintColor: colors.textFaint,
            tabBarStyle: {
              backgroundColor: colors.surface,
              borderTopColor: colors.line,
            },
            tabBarIcon: ({ color, size }) => (
              <Ionicons name={ICONS[route.name]} size={size} color={color} />
            ),
          })}
        >
          <Tab.Screen name="Home" component={HomeScreen} />
          <Tab.Screen name="Statistiche" component={StatsScreen} />
          <Tab.Screen name="Abbonamenti" component={SubscriptionsScreen} />
          <Tab.Screen name="Storico" component={HistoryScreen} />
        </Tab.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

const stylesApp = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  splashTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
  },
  errorText: {
    color: colors.expense,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
