import { useState } from 'react';
import { X, Plus, Calculator, CheckCircle2, AlertTriangle } from 'lucide-react';
import axios from 'axios';

const AGGS = ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'COUNT_DISTINCT', 'RATIO', 'PCT_CHANGE', 'PP_CHANGE'];

const CustomKPIModal = ({
  open,
  classifiedModel,
  actualRecords = [],
  apiBase = '',
  onCreate,
  onClose,
}) => {
  const measures = (classifiedModel?.measures || []).filter((m) => !m.is_hidden);
  const dimensions = (classifiedModel?.dimensions || []).concat(classifiedModel?.time_dimensions || []).filter((d) => !d.is_hidden);

  const [form, setForm] = useState({
    kpi_name: '',
    description: '',
    primary_measure: measures[0]?.technical_name || '',
    secondary_measure: '',
    aggregation: 'SUM',
    formula: '',
    dimensions: dimensions.slice(0, 2).map((d) => d.technical_name),
    unit: '',
    decimal_precision: 2,
    comparison_logic: 'Period-over-period',
    trend_direction: 'higher_is_better',
    format_hint: 'number',
    supporting_text: '',
    recommended_chart: 'bar_column',
  });
  const [validation, setValidation] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const insertToken = (tok) => {
    setForm((prev) => ({
      ...prev,
      formula: prev.formula ? `${prev.formula} ${tok}` : tok,
    }));
  };

  const handleValidate = async () => {
    setSubmitting(true);
    try {
      const res = await axios.post(`${apiBase}/api/v1/cds/validate-kpi`, {
        model_id: classifiedModel.model_id,
        actual_records: actualRecords,
        is_edited: false,
        is_custom: true,
        kpi: {
          ...form,
          secondary_measure: form.secondary_measure || null,
          formula: form.formula || null,
        },
      });
      setValidation(res.data);
      return res.data;
    } catch (err) {
      setValidation({ validation: { is_valid: false, errors: [err.response?.data?.detail || err.message], warnings: [] } });
      return null;
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const res = await handleValidate();
    if (res?.validation?.is_valid && res?.scored_kpi) {
      onCreate(res.scored_kpi);
      onClose();
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(16, 42, 67, 0.5)',
        zIndex: 1250,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '620px',
          maxWidth: '96vw',
          maxHeight: '90vh',
          background: '#FFFFFF',
          borderRadius: '6px',
          boxShadow: '0 18px 44px rgba(16, 42, 67, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', background: '#102A43', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Plus size={17} /> Create Custom KPI Widget
          </h3>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.82rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              <strong>KPI Name *</strong>
              <input type="text" required className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.kpi_name} onChange={(e) => setForm({ ...form, kpi_name: e.target.value })} placeholder="e.g., Net Margin per Order" />
            </label>
            <label>
              <strong>Aggregation</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.aggregation} onChange={(e) => setForm({ ...form, aggregation: e.target.value })}>
                {AGGS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          </div>

          <label>
            <strong>Business Description</strong>
            <input type="text" className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Explain what this KPI tracks..." />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              <strong>Primary Measure *</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.primary_measure} onChange={(e) => setForm({ ...form, primary_measure: e.target.value })}>
                {measures.map((m) => (
                  <option key={m.technical_name} value={m.technical_name}>{m.label} ({m.technical_name})</option>
                ))}
              </select>
            </label>
            <label>
              <strong>Secondary Measure</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.secondary_measure} onChange={(e) => setForm({ ...form, secondary_measure: e.target.value })}>
                <option value="">None</option>
                {measures.map((m) => (
                  <option key={m.technical_name} value={m.technical_name}>{m.label} ({m.technical_name})</option>
                ))}
              </select>
            </label>
          </div>

          {/* Formula Builder */}
          <div>
            <strong>Formula Builder (Optional)</strong>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', margin: '6px 0' }}>
              {['SUM(', 'AVG(', 'COUNT_DISTINCT(', '+', '-', '*', '/', '* 100'].map((op) => (
                <button key={op} type="button" className="sac-topn-btn" onClick={() => insertToken(op)}>{op}</button>
              ))}
              {measures.slice(0, 5).map((m) => (
                <button key={m.technical_name} type="button" className="sac-topn-btn" onClick={() => insertToken(m.technical_name)}>
                  {m.technical_name}
                </button>
              ))}
            </div>
            <input
              type="text"
              className="demo-search"
              style={{ width: '100%', fontFamily: 'monospace' }}
              value={form.formula}
              onChange={(e) => setForm({ ...form, formula: e.target.value })}
              placeholder="e.g., (NetAmount - CostAmount) / NetAmount * 100"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
            <label>
              <strong>Unit / Currency</strong>
              <input type="text" className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="USD, %, EA" />
            </label>
            <label>
              <strong>Comparison Logic</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.comparison_logic} onChange={(e) => setForm({ ...form, comparison_logic: e.target.value })}>
                <option value="Period-over-period">Period-over-period</option>
                <option value="Previous Year">Previous Year</option>
                <option value="Target Comparison">Target Comparison</option>
              </select>
            </label>
            <label>
              <strong>Trend Direction</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.trend_direction} onChange={(e) => setForm({ ...form, trend_direction: e.target.value })}>
                <option value="higher_is_better">Higher is Better</option>
                <option value="lower_is_better">Lower is Better</option>
                <option value="neutral">Neutral</option>
              </select>
            </label>
          </div>

          {validation?.validation && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: '4px',
                background: validation.validation.is_valid ? '#ECFDF5' : '#FEF2F2',
                border: `1px solid ${validation.validation.is_valid ? '#13865C' : '#D04452'}`,
                color: validation.validation.is_valid ? '#13865C' : '#D04452',
                fontSize: '0.76rem',
              }}
            >
              {validation.validation.is_valid ? (
                <><CheckCircle2 size={13} /> Validated! Actual computed value ({actualRecords.length} rows): <strong>{validation.validation.calculated_actual_value}</strong></>
              ) : (
                <><AlertTriangle size={13} /> {validation.validation.errors?.join('; ')}</>
              )}
            </div>
          )}
        </div>

        <div style={{ padding: '12px 18px', borderTop: '1px solid #D8E5F1', display: 'flex', justifyContent: 'space-between', background: '#F8FAFC' }}>
          <button type="button" className="btn-toggle" onClick={handleValidate} disabled={submitting}>
            <Calculator size={14} /> Validate Formula
          </button>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-toggle" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-generate" disabled={submitting}>Create &amp; Add KPI</button>
          </div>
        </div>
      </form>
    </div>
  );
};

export default CustomKPIModal;
