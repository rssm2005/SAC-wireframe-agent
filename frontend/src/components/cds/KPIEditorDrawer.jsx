import { useState } from 'react';
import { X, RotateCcw, CheckCircle2, AlertTriangle, Calculator } from 'lucide-react';
import axios from 'axios';

const AGGREGATIONS = ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'COUNT_DISTINCT', 'RATIO', 'PCT_CHANGE', 'PP_CHANGE', 'FORMULA'];

const KPIEditorDrawer = ({
  open,
  scoredKpi,
  originalAiKpi,
  classifiedModel,
  actualRecords = [],
  apiBase = '',
  onSave,
  onCancel,
}) => {
  const measures = (classifiedModel?.measures || []).filter((m) => !m.is_hidden);
  const dimensions = (classifiedModel?.dimensions || []).concat(classifiedModel?.time_dimensions || []).filter((d) => !d.is_hidden);

  const [form, setForm] = useState(() => {
    if (!scoredKpi) return null;
    const k = scoredKpi.kpi;
    return {
      kpi_id: k.kpi_id,
      kpi_name: k.kpi_name || '',
      description: k.business_explanation || '',
      primary_measure: k.source_measure || (measures[0]?.technical_name || ''),
      secondary_measure: (k.source_measures && k.source_measures[1]) || '',
      additional_measures: (k.source_measures || []).slice(2),
      aggregation: k.aggregation || 'SUM',
      formula: k.formula || '',
      dimensions: k.suitable_dimensions || [],
      unit: k.unit || '',
      currency_field: k.currency_field || '',
      decimal_precision: scoredKpi.decimal_precision ?? 2,
      comparison_logic: scoredKpi.comparison_logic || 'Period-over-period',
      trend_direction: scoredKpi.trend_direction || 'higher_is_better',
      format_hint: k.format_hint || 'number',
      supporting_text: scoredKpi.supporting_text || k.reason_for_selection || '',
      recommended_chart: k.recommended_chart || 'bar_column',
    };
  });
  const [validation, setValidation] = useState(null);
  const [validating, setValidating] = useState(false);

  if (!open || !form) return null;

  const runLiveValidation = async (nextForm = form) => {
    setValidating(true);
    try {
      const res = await axios.post(`${apiBase}/api/v1/cds/validate-kpi`, {
        model_id: classifiedModel.model_id,
        actual_records: actualRecords,
        is_edited: true,
        is_custom: Boolean(scoredKpi?.is_custom),
        kpi: {
          ...nextForm,
          secondary_measure: nextForm.secondary_measure || null,
          formula: nextForm.formula || null,
        },
      });
      setValidation(res.data);
      return res.data;
    } catch (err) {
      setValidation({
        validation: { is_valid: false, errors: [err.response?.data?.detail || err.message], warnings: [] },
      });
      return null;
    } finally {
      setValidating(false);
    }
  };

  const handleSave = async () => {
    const res = await runLiveValidation(form);
    if (res?.validation?.is_valid && res?.scored_kpi) {
      onSave(res.scored_kpi);
    }
  };

  const handleResetToAi = () => {
    if (!originalAiKpi) return;
    const k = originalAiKpi.kpi;
    const resetForm = {
      kpi_id: k.kpi_id,
      kpi_name: k.kpi_name,
      description: k.business_explanation,
      primary_measure: k.source_measure,
      secondary_measure: (k.source_measures && k.source_measures[1]) || '',
      additional_measures: (k.source_measures || []).slice(2),
      aggregation: k.aggregation,
      formula: k.formula || '',
      dimensions: k.suitable_dimensions || [],
      unit: k.unit || '',
      currency_field: k.currency_field || '',
      decimal_precision: originalAiKpi.decimal_precision ?? 2,
      comparison_logic: originalAiKpi.comparison_logic || 'Period-over-period',
      trend_direction: originalAiKpi.trend_direction || 'higher_is_better',
      format_hint: k.format_hint || 'number',
      supporting_text: originalAiKpi.supporting_text || k.reason_for_selection || '',
      recommended_chart: k.recommended_chart || 'bar_column',
    };
    setForm(resetForm);
    runLiveValidation(resetForm);
  };

  const toggleDim = (tech) => {
    setForm((prev) => ({
      ...prev,
      dimensions: prev.dimensions.includes(tech)
        ? prev.dimensions.filter((d) => d !== tech)
        : [...prev.dimensions, tech],
    }));
  };

  const previewVal = validation?.validation?.calculated_actual_value ?? scoredKpi?.actual_value;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.5)',
        backdropFilter: 'blur(2px)',
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onCancel}
    >
      <aside
        style={{
          width: '560px',
          maxWidth: '94vw',
          maxHeight: '86vh',
          background: '#FFFFFF',
          borderRadius: '12px',
          boxShadow: '0 20px 44px rgba(15, 23, 42, 0.25)',
          border: '1px solid #DCE7F3',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '14px 18px', background: '#102A43', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.7rem', color: '#91C9ED', fontWeight: 600 }}>KPI CONFIGURATION</div>
            <h3 style={{ margin: '2px 0 0', fontSize: '1rem', fontWeight: 700 }}>{form.kpi_name || 'Edit KPI'}</h3>
          </div>
          <button type="button" onClick={onCancel} style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer' }} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.82rem' }}>
          {/* Live Recalculated Preview */}
          <div style={{ padding: '10px 12px', background: '#F4F8FD', border: '1px solid #D8E5F1', borderLeft: '5px solid #1769C2', borderRadius: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#657C93' }}>
              <span>LIVE ACTUAL PREVIEW ({actualRecords.length} actual records)</span>
              <span>{form.unit || form.currency_field || ''}</span>
            </div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#1769C2', marginTop: '2px' }}>
              {previewVal !== null && previewVal !== undefined ? Number(previewVal).toLocaleString(undefined, { maximumFractionDigits: form.decimal_precision }) : '—'}
              {form.unit === '%' ? '%' : ''}
            </div>
          </div>

          <label>
            <strong>KPI Title</strong>
            <input type="text" className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.kpi_name} onChange={(e) => setForm({ ...form, kpi_name: e.target.value })} />
          </label>

          <label>
            <strong>Business Description</strong>
            <textarea className="demo-search" rows={2} style={{ width: '100%', marginTop: '4px' }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              <strong>Primary Measure</strong>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
            <label>
              <strong>Aggregation</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.aggregation} onChange={(e) => setForm({ ...form, aggregation: e.target.value })}>
                {AGGREGATIONS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label>
              <strong>Unit / Symbol</strong>
              <input type="text" className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="USD, %, EA..." />
            </label>
            <label>
              <strong>Decimals</strong>
              <input type="number" min={0} max={4} className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.decimal_precision} onChange={(e) => setForm({ ...form, decimal_precision: Number(e.target.value) })} />
            </label>
          </div>

          <label>
            <strong>Formula (Optional — e.g. (NetAmount - CostAmount) / NetAmount * 100)</strong>
            <input type="text" className="demo-search" style={{ width: '100%', marginTop: '4px', fontFamily: 'monospace' }} value={form.formula} onChange={(e) => setForm({ ...form, formula: e.target.value })} />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              <strong>Comparison Logic</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.comparison_logic} onChange={(e) => setForm({ ...form, comparison_logic: e.target.value })}>
                <option value="Previous Period">Previous Period</option>
                <option value="Previous Year">Previous Year</option>
                <option value="Target Comparison">Target Comparison</option>
                <option value="Period-over-period">Period-over-period</option>
                <option value="Variance">Variance</option>
                <option value="Percentage Change">Percentage Change</option>
                <option value="Percentage-Point Change">Percentage-Point Change (pp)</option>
              </select>
            </label>
            <label>
              <strong>Trend Interpretation</strong>
              <select className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.trend_direction} onChange={(e) => setForm({ ...form, trend_direction: e.target.value })}>
                <option value="higher_is_better">Higher is Favourable (Green ↑)</option>
                <option value="lower_is_better">Lower is Favourable (Green ↓)</option>
                <option value="neutral">Neutral (Grey)</option>
              </select>
            </label>
          </div>

          <label>
            <strong>Supporting Text</strong>
            <input type="text" className="demo-search" style={{ width: '100%', marginTop: '4px' }} value={form.supporting_text} onChange={(e) => setForm({ ...form, supporting_text: e.target.value })} />
          </label>

          <div>
            <strong>Breakdown Dimensions</strong>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
              {dimensions.slice(0, 12).map((d) => {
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle2 size={14} /> Formula &amp; bindings valid. Calculated actual value: <strong>{validation.validation.calculated_actual_value}</strong>
                </div>
              ) : (
                <div>
                  <AlertTriangle size={14} /> {validation.validation.errors?.join('; ')}
                </div>
              )}
              {validation.validation.warnings?.length > 0 && (
                <div style={{ color: '#92400E', marginTop: '4px' }}>
                  Warning: {validation.validation.warnings.join(' ')}
                </div>
              )}
            </div>
          )}
        </div>

        <div style={{ padding: '12px 18px', borderTop: '1px solid #D8E5F1', display: 'flex', justifyContent: 'space-between', gap: '8px', background: '#F8FAFC' }}>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" className="btn-toggle" onClick={() => runLiveValidation(form)} disabled={validating}>
              <Calculator size={14} /> {validating ? 'Validating...' : 'Validate & Recalculate'}
            </button>
            {originalAiKpi && (
              <button type="button" className="btn-toggle" onClick={handleResetToAi}>
                <RotateCcw size={14} /> Reset to AI
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" className="btn-toggle" onClick={onCancel}>Cancel</button>
            <button type="button" className="btn-generate" onClick={handleSave} disabled={validating}>Save KPI</button>
          </div>
        </div>
      </aside>
    </div>
  );
};

export default KPIEditorDrawer;
