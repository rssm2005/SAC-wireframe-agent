import { useState } from 'react';
import { X, BarChart3, CheckCircle2, AlertTriangle } from 'lucide-react';
import axios from 'axios';

const SAC_CHART_TYPES = [
  { id: 'bar_column', label: 'Bar / Column (SAC Native)' },
  { id: 'stacked_bar_column', label: 'Stacked Bar / Column (SAC Native)' },
  { id: 'line', label: 'Line Chart (SAC Native)' },
  { id: 'area', label: 'Area Chart (SAC Native)' },
  { id: 'combination_column_line', label: 'Combination Column & Line (SAC Native)' },
  { id: 'donut', label: 'Donut Chart (SAC Native)' },
  { id: 'pie', label: 'Pie Chart (SAC Native)' },
  { id: 'waterfall', label: 'Waterfall Chart (SAC Native)' },
  { id: 'table', label: 'Analytical Table (SAC Native)' },
];

const CustomChartModal = ({ open, classifiedModel, apiBase = '', onCreate, onClose }) => {
  const measures = (classifiedModel?.measures || []).filter((m) => !m.is_hidden);
  const dimensions = (classifiedModel?.time_dimensions || []).concat(classifiedModel?.dimensions || []).filter((d) => !d.is_hidden);

  const [form, setForm] = useState(() => ({
    title: '',
    chart_type: 'bar_column',
    measure: measures[0]?.technical_name || '',
    secondary_measure: '',
    dimensions: dimensions[0] ? [dimensions[0].technical_name] : [],
    aggregation: 'SUM',
  }));
  const [validation, setValidation] = useState(null);
  const [busy, setBusy] = useState(false);

  if (!open || !classifiedModel) return null;

  const toggleDim = (tech) => {
    setForm((prev) => ({
      ...prev,
      dimensions: prev.dimensions.includes(tech)
        ? prev.dimensions.filter((d) => d !== tech)
        : [...prev.dimensions, tech],
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await axios.post(`${apiBase}/api/v1/cds/validate-chart`, {
        model_id: classifiedModel.model_id,
        ...form,
        secondary_measure: form.secondary_measure || null,
      });
      setValidation(res.data);
      if (res.data.is_valid && res.data.chart) {
        onCreate(res.data.chart);
        onClose();
      }
    } catch (err) {
      setValidation({ is_valid: false, errors: [err.response?.data?.detail || err.message] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(16, 42, 67, 0.5)',
        zIndex: 1260,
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
          width: '560px',
          maxWidth: '95vw',
          background: '#FFFFFF',
          borderRadius: '6px',
          boxShadow: '0 18px 44px rgba(16, 42, 67, 0.24)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', background: '#102A43', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: '0.98rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BarChart3 size={17} /> Create Custom SAC Chart — {classifiedModel.model_id}
          </h3>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.82rem' }}>
          <label>
            <strong>Chart Title *</strong>
            <input type="text" required className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g., Net Revenue by Sales Organization" />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              <strong>SAC Chart Type</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.chart_type} onChange={(e) => setForm({ ...form, chart_type: e.target.value })}>
                {SAC_CHART_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label>
              <strong>Aggregation</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.aggregation} onChange={(e) => setForm({ ...form, aggregation: e.target.value })}>
                {['SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'COUNT_DISTINCT'].map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              <strong>Primary Measure *</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.measure} onChange={(e) => setForm({ ...form, measure: e.target.value })}>
                {measures.map((m) => <option key={m.technical_name} value={m.technical_name}>{m.label}</option>)}
              </select>
            </label>
            <label>
              <strong>Secondary Measure (Optional)</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.secondary_measure} onChange={(e) => setForm({ ...form, secondary_measure: e.target.value })}>
                <option value="">None</option>
                {measures.map((m) => <option key={m.technical_name} value={m.technical_name}>{m.label}</option>)}
              </select>
            </label>
          </div>

          <div>
            <strong>Dimensions *</strong>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
              {dimensions.map((d) => {
                const active = form.dimensions.includes(d.technical_name);
                return (
                  <button
                    key={d.technical_name}
                    type="button"
                    onClick={() => toggleDim(d.technical_name)}
                    style={{
                      fontSize: '0.72rem',
                      padding: '3px 8px',
                      borderRadius: '3px',
                      border: `1px solid ${active ? '#1769C2' : '#D8E5F1'}`,
                      background: active ? '#EAF3FA' : '#FFFFFF',
                      color: active ? '#1769C2' : '#475569',
                      cursor: 'pointer',
                      fontWeight: active ? 700 : 500,
                    }}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          {validation && !validation.is_valid && (
            <div style={{ padding: '8px 10px', borderRadius: '4px', background: '#FEF2F2', border: '1px solid #D04452', color: '#D04452', fontSize: '0.76rem' }}>
              <AlertTriangle size={13} /> {validation.errors?.join('; ')}
            </div>
          )}
          {validation?.is_valid && (
            <div style={{ padding: '8px 10px', borderRadius: '4px', background: '#ECFDF5', border: '1px solid #13865C', color: '#13865C', fontSize: '0.76rem' }}>
              <CheckCircle2 size={13} /> Valid SAC chart specification.
            </div>
          )}
        </div>

        <div style={{ padding: '12px 18px', borderTop: '1px solid #D8E5F1', display: 'flex', justifyContent: 'flex-end', gap: '8px', background: '#F8FAFC' }}>
          <button type="button" className="btn-toggle" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-generate" disabled={busy}>Create Custom Chart</button>
        </div>
      </form>
    </div>
  );
};

export default CustomChartModal;
