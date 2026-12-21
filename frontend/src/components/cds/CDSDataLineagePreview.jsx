import { useState, useMemo } from 'react';
import { ShieldCheck, Lock, Table as TableIcon, Sparkles, RefreshCw } from 'lucide-react';

const CDSDataLineagePreview = ({
  dataPayload,
  privacyPolicy,
  onChangePrivacyPolicy,
  onRegenerate,
  loading,
}) => {
  const [activeTab, setActiveTab] = useState('actual'); // actual | synthetic | exploratory
  const [search, setSearch] = useState('');

  const columns = useMemo(() => dataPayload?.columns || [], [dataPayload]);
  const lineage = dataPayload?.lineage || {};
  const privacy = dataPayload?.privacy || {};

  const rows = useMemo(() => {
    if (!dataPayload) return [];
    if (activeTab === 'actual') return dataPayload.actual_rows || [];
    if (activeTab === 'synthetic') return dataPayload.synthetic_rows || [];
    return dataPayload.exploratory_rows || [];
  }, [dataPayload, activeTab]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      columns.some((c) => String(r[c.technical_name] ?? '').toLowerCase().includes(q))
    );
  }, [rows, columns, search]);

  if (!dataPayload) return null;

  const togglePolicy = (key) => {
    onChangePrivacyPolicy({ ...privacyPolicy, [key]: !privacyPolicy[key] });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Lineage & Privacy Control Card */}
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3>
              <TableIcon size={18} color="#1769C2" /> CDS Data Preview &amp; Lineage Separation
            </h3>
            <p className="demo-subtitle">
              Strict separation between actual records ({lineage.actual_count ?? 20}), generated synthetic records ({lineage.synthetic_count ?? 50}), and exploratory combined view ({lineage.total_exploratory_count ?? 70}).
            </p>
          </div>
          {onRegenerate && (
            <button type="button" className="btn-toggle" onClick={onRegenerate} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Re-profile &amp; Regenerate {lineage.synthetic_count ?? 50} Synthetic
            </button>
          )}
        </div>

        {/* Strict Lineage Disclaimer */}
        <div className="isolation-banner" style={{ marginBottom: '12px' }}>
          <ShieldCheck size={18} style={{ flexShrink: 0 }} />
          <div style={{ fontSize: '0.8rem' }}>
            <div><strong>Actual Lineage ({lineage.actual_count ?? 20} rows):</strong> {lineage.actual_disclaimer}</div>
            <div style={{ marginTop: '3px', color: '#475569' }}>
              <strong>Synthetic Lineage ({lineage.synthetic_count ?? 50} rows):</strong> {lineage.synthetic_disclaimer}
            </div>
          </div>
        </div>

        {/* Admin-Controlled LLM Privacy Policy */}
        <div
          style={{
            padding: '10px 12px',
            background: '#EAF3FA',
            border: '1px solid #C8DDF0',
            borderRadius: '5px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#163A5F', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Lock size={13} color="#1769C2" /> Admin LLM Data-Sharing &amp; Masking Policy
            </span>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: privacy.llm_rows_exposed === 0 ? '#13865C' : '#D99126' }}>
              LLM Rows Exposed: {privacy.llm_rows_exposed ?? 0} | Masked Fields: {(privacy.masked_fields || []).length}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '0.75rem', color: '#20364D' }}>
            {[
              { key: 'mask_customer_ids', label: 'Mask Customer IDs' },
              { key: 'mask_employee_ids', label: 'Mask Employee IDs' },
              { key: 'mask_document_ids', label: 'Mask Document IDs' },
              { key: 'exclude_sensitive_fields', label: 'Exclude Sensitive Fields' },
              { key: 'allow_llm_statistical_profile', label: 'Allow Sanitized Statistical Profile' },
            ].map((item) => (
              <label key={item.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(privacyPolicy[item.key])}
                  onChange={() => togglePolicy(item.key)}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Lineage Tabs & Search */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`sac-topn-btn ${activeTab === 'actual' ? 'active' : ''}`}
              style={{ padding: '6px 12px', fontSize: '0.76rem' }}
              onClick={() => setActiveTab('actual')}
            >
              Actual Records ({lineage.actual_count ?? 20})
            </button>
            <button
              type="button"
              className={`sac-topn-btn ${activeTab === 'synthetic' ? 'active' : ''}`}
              style={{ padding: '6px 12px', fontSize: '0.76rem' }}
              onClick={() => setActiveTab('synthetic')}
            >
              <Sparkles size={11} style={{ marginRight: '4px' }} />
              Synthetic Records ({lineage.synthetic_count ?? 70})
            </button>
            <button
              type="button"
              className={`sac-topn-btn ${activeTab === 'exploratory' ? 'active' : ''}`}
              style={{ padding: '6px 12px', fontSize: '0.76rem' }}
              onClick={() => setActiveTab('exploratory')}
            >
              Exploratory Combined ({lineage.total_exploratory_count ?? 90})
            </button>
          </div>
          <input
            type="text"
            className="demo-search"
            style={{ maxWidth: '300px' }}
            placeholder="Filter preview rows..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Table */}
        <div className="demo-table-wrap" style={{ maxHeight: '400px' }}>
          <table className="demo-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Lineage</th>
                {columns.map((c) => (
                  <th key={c.technical_name} style={{ textAlign: c.role === 'measure' ? 'right' : 'left', whiteSpace: 'nowrap' }}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, idx) => {
                const isSynth = row.__lineage === 'synthetic';
                return (
                  <tr key={idx}>
                    <td style={{ color: '#657C93', fontSize: '0.74rem' }}>{idx + 1}</td>
                    <td>
                      <span
                        style={{
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '3px',
                          background: isSynth ? '#FEF3C7' : '#DCFCE7',
                          color: isSynth ? '#92400E' : '#166534',
                        }}
                      >
                        {isSynth ? 'SYNTHETIC' : (lineage.is_live_sap ? 'ACTUAL SAP' : 'ACTUAL REF')}
                      </span>
                    </td>
                    {columns.map((c) => {
                      const val = row[c.technical_name];
                      const isMeas = c.role === 'measure';
                      return (
                        <td
                          key={c.technical_name}
                          style={{
                            textAlign: isMeas ? 'right' : 'left',
                            whiteSpace: 'nowrap',
                            fontVariantNumeric: isMeas ? 'tabular-nums' : undefined,
                          }}
                        >
                          {val == null
                            ? '—'
                            : isMeas && Number.isFinite(Number(val))
                              ? Number(val).toLocaleString(undefined, { maximumFractionDigits: 2 })
                              : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default CDSDataLineagePreview;
