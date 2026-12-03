import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Portfolio, PortfolioTransaction, TransactionType } from '../../types';
import { Plus, Receipt, Trash2, ArrowDownUp } from 'lucide-react';
import { fmtMoney } from './QuantShared';

interface TransactionLedgerPanelProps {
  portfolio: Portfolio;
  onPortfolioUpdated: (updated: Portfolio) => void;
}

const TX_TYPES: { value: TransactionType; label: string }[] = [
  { value: 'DEPOSIT', label: 'Cash Deposit' },
  { value: 'WITHDRAWAL', label: 'Cash Withdrawal' },
  { value: 'BUY', label: 'Buy Security' },
  { value: 'SELL', label: 'Sell Security' },
  { value: 'DIVIDEND', label: 'Dividend Received' },
  { value: 'SPLIT', label: 'Stock Split' },
];

export const TransactionLedgerPanel: React.FC<TransactionLedgerPanelProps> = ({
  portfolio,
  onPortfolioUpdated,
}) => {
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>(portfolio.transactions || []);
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<TransactionType>('DEPOSIT');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [ticker, setTicker] = useState('');
  const [shares, setShares] = useState('');
  const [price, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [splitRatio, setSplitRatio] = useState('2');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getTransactions(portfolio.id)
      .then(setTransactions)
      .catch(() => {
        setTransactions(portfolio.transactions || []);
      });
  }, [portfolio.id, portfolio.updatedAt]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const parsedAmount =
        type === 'SPLIT'
          ? 0
          : amount
          ? Number(amount)
          : shares && price
          ? Number(shares) * Number(price)
          : 0;

      const res = await api.addTransaction(portfolio.id, {
        type,
        date,
        ticker: ticker.trim().toUpperCase() || undefined,
        shares: shares ? Number(shares) : undefined,
        price: price ? Number(price) : undefined,
        amount: parsedAmount,
        splitRatio: type === 'SPLIT' ? Number(splitRatio) : undefined,
        note,
      });
      setTransactions(res.transactions);
      if (res.portfolio) onPortfolioUpdated(res.portfolio);
      setShowForm(false);
      setTicker('');
      setShares('');
      setPrice('');
      setAmount('');
      setNote('');
    } catch (err: any) {
      setError(err.message || 'Failed to record transaction');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (txId: string) => {
    try {
      const res = await api.deleteTransaction(portfolio.id, txId);
      setTransactions(res.transactions);
    } catch (err: any) {
      setError(err.message || 'Failed to delete transaction');
    }
  };

  return (
    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 mt-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <Receipt className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Cash Flow & Corporate Action Ledger</h3>
            <p className="text-[11px] text-slate-400">
              Tracks deposits, withdrawals, buys, sells, dividends, and stock splits for Money-Weighted Return (XIRR)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{showForm ? 'Close Form' : 'Record Transaction'}</span>
        </button>
      </div>

      {error && (
        <div className="mb-3 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
          {error}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="mb-4 p-4 bg-[#0f0f12] border border-white/10 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Event Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as TransactionType)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              {TX_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
            />
          </div>

          {(type === 'BUY' || type === 'SELL' || type === 'DIVIDEND' || type === 'SPLIT') && (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Ticker</label>
              <input
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                placeholder="AAPL"
                required
                className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
              />
            </div>
          )}

          {type === 'SPLIT' ? (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Split Ratio (e.g. 4 for 4:1)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={splitRatio}
                onChange={(e) => setSplitRatio(e.target.value)}
                required
                className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
              />
            </div>
          ) : (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Amount (USD)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 2500.00"
                required
                className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
              />
            </div>
          )}

          {(type === 'BUY' || type === 'SELL') && (
            <>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Shares (Optional)</label>
                <input
                  type="number"
                  step="0.0001"
                  value={shares}
                  onChange={(e) => setShares(e.target.value)}
                  className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Exec Price (Optional)</label>
                <input
                  type="number"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2">
            <label className="block text-[11px] text-slate-400 mb-1">Note</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional description..."
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold py-2 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Entry'}
            </button>
          </div>
        </form>
      )}

      {transactions.length === 0 ? (
        <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-white/10 rounded-xl">
          <ArrowDownUp className="w-5 h-5 mx-auto mb-1.5 text-slate-600" />
          No ledger events recorded yet. Adding positions automatically logs BUY/SELL records, or record cash flows & splits manually.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 px-3 font-medium">Type</th>
                <th className="py-2 px-3 font-medium">Ticker</th>
                <th className="py-2 px-3 font-medium text-right">Amount / Ratio</th>
                <th className="py-2 px-3 font-medium">Note</th>
                <th className="py-2 pl-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {transactions.slice(0, 12).map((tx) => (
                <tr key={tx.id} className="hover:bg-white/[0.02]">
                  <td className="py-2 pr-3 font-mono text-slate-300 tabular-nums">{tx.date}</td>
                  <td className="py-2 px-3 font-mono font-semibold text-slate-200">{tx.type}</td>
                  <td className="py-2 px-3 font-mono text-blue-400">{tx.ticker || 'CASH'}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-200">
                    {tx.type === 'SPLIT' ? `${tx.splitRatio}:1 Split` : fmtMoney(tx.amount)}
                  </td>
                  <td className="py-2 px-3 text-slate-400 truncate max-w-[260px]">{tx.note || '—'}</td>
                  <td className="py-2 pl-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(tx.id)}
                      className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                      title="Delete transaction"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
