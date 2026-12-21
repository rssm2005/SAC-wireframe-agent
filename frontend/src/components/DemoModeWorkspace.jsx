import { useState, useEffect } from 'react';
import axios from 'axios';
import {
  Loader2, Database, Layers, Table as TableIcon, Sparkles,
  LayoutDashboard, CheckCircle2, Play, ChevronRight, ShieldCheck,
  AlertCircle, RotateCcw
} from 'lucide-react';
import MetadataExplorer from './MetadataExplorer';
import SimulatedDataGrid from './SimulatedDataGrid';
import KpiRecommendationsPanel from './KpiRecommendationsPanel';
import SacSalesDashboard from './sac/SacSalesDashboard';
import './sac/sacDashboard.css';

const STEPS = [
  { id: 1, title: 'Select AM', icon: Database },
  { id: 2, title: 'Extract Metadata', icon: Database },
  { id: 3, title: 'Auto-Classify', icon: Layers },
  { id: 4, title: 'Data Preview (250)', icon: TableIcon },
  { id: 5, title: 'AI KPIs (5–6)', icon: Sparkles },
  { id: 6, title: '10 SAC Dashboards', icon: LayoutDashboard },
];

const DemoModeWorkspace = ({ apiBase = '', onDashboardActiveChange }) => {
  const [activeStep, setActiveStep] = useState(1);
  const [maxReachedStep, setMaxReachedStep] = useState(1);
  const [demoStatus, setDemoStatus] = useState(null);
  const [models, setModels] = useState([]);
  const [selectedModelId, setSelectedModelId] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [error, setError] = useState(null);

  const [extractedMetadata, setExtractedMetadata] = useState(null);
  const [classifiedModel, setClassifiedModel] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [previewSeed, setPreviewSeed] = useState(42);
  const [kpiResponse, setKpiResponse] = useState(null);
  const [selectedKpiIds, setSelectedKpiIds] = useState(new Set());
  const [wireframeData, setWireframeData] = useState(null);

  // Notify parent App when full-screen SAC 10-page dashboard view is active (to avoid double headers)
  useEffect(() => {
    if (onDashboardActiveChange) {
      onDashboardActiveChange(activeStep === 6 && Boolean(wireframeData));
    }
    return () => {
      if (onDashboardActiveChange) onDashboardActiveChange(false);
    };
  }, [activeStep, wireframeData, onDashboardActiveChange]);

  // Load sample models catalog on mount
  useEffect(() => {
    let cancelled = false;
    const loadCatalog = async () => {
      try {
        const [statusRes, modelsRes] = await Promise.all([
          axios.get(`${apiBase}/api/v1/demo/status`),
          axios.get(`${apiBase}/api/v1/demo/models`),
        ]);
        if (cancelled) return;
        setDemoStatus(statusRes.data);
        const list = modelsRes.data?.models || [];
        setModels(list);
        if (list.length > 0) setSelectedModelId(list[0].model_id);
      } catch (err) {
        if (!cancelled) {
          setError(`Unable to load Demo Mode catalog from backend (${err.message}). Make sure FastAPI is running on port 8000.`);
        }
      }
    };
    loadCatalog();
    return () => { cancelled = true; };
  }, [apiBase]);

  const markStep = (step) => {
    setActiveStep(step);
    setMaxReachedStep((prev) => Math.max(prev, step));
  };

  const resetDownstream = () => {
    setExtractedMetadata(null);
    setClassifiedModel(null);
    setPreviewData(null);
    setKpiResponse(null);
    setSelectedKpiIds(new Set());
    setWireframeData(null);
    setMaxReachedStep(1);
    setActiveStep(1);
  };

  const handleExtractMetadata = async () => {
    if (!selectedModelId) return null;
    setLoading(true);
    setLoadingLabel('Extracting OData EDMX metadata, annotations, and relationships...');
    setError(null);
    try {
      const res = await axios.post(`${apiBase}/api/v1/demo/extract-metadata`, { model_id: selectedModelId });
      setExtractedMetadata(res.data);
      markStep(2);
      return res.data;
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleClassify = async () => {
    if (!selectedModelId) return null;
    setLoading(true);
    setLoadingLabel('Classifying measures, dimensions, additivity, and KPI suitability from metadata...');
    setError(null);
    try {
      const res = await axios.post(`${apiBase}/api/v1/demo/classify`, { model_id: selectedModelId });
      setClassifiedModel(res.data);
      markStep(3);
      return res.data;
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewData = async (nextSeed = previewSeed) => {
    if (!selectedModelId) return null;
    setLoading(true);
    setLoadingLabel('Generating 250 distinct simulated records locally (isolated from LLM)...');
    setError(null);
    try {
      const res = await axios.post(`${apiBase}/api/v1/demo/preview-data`, {
        model_id: selectedModelId,
        num_rows: 250,
        seed: nextSeed,
      });
      setPreviewData(res.data);
      setPreviewSeed(nextSeed);
      markStep(4);
      return res.data;
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleRecommendKpis = async () => {
    if (!selectedModelId) return null;
    setLoading(true);
    setLoadingLabel('Sending metadata ONLY (0 data rows) to Gemini for KPI recommendations...');
    setError(null);
    try {
      const res = await axios.post(`${apiBase}/api/v1/demo/recommend-kpis`, { model_id: selectedModelId });
      setKpiResponse(res.data);
      setSelectedKpiIds(new Set((res.data?.kpis || []).map((k) => k.kpi_id)));
      markStep(5);
      return res.data;
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateWireframe = async (overrideKpis = null) => {
    if (!selectedModelId) return null;
    setLoading(true);
    setLoadingLabel('Building & validating multi-page enterprise dashboard wireframe...');
    setError(null);
    try {
      const kpisToSend = overrideKpis || (kpiResponse?.kpis || []).filter((k) => selectedKpiIds.has(k.kpi_id));
      const res = await axios.post(`${apiBase}/api/v1/demo/generate-wireframe`, {
        model_id: selectedModelId,
        selected_kpis: kpisToSend,
      });
      setWireframeData(res.data);
      markStep(6);
      return res.data;
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleRunFullWorkflow = async () => {
    if (!selectedModelId) return;
    setError(null);
    const ext = await handleExtractMetadata();
    if (!ext) return;
    const cls = await handleClassify();
    if (!cls) return;
    const prv = await handlePreviewData(previewSeed);
    if (!prv) return;
    const kpiRes = await handleRecommendKpis();
    if (!kpiRes) return;
    await handleGenerateWireframe(kpiRes.kpis || []);
  };

  const toggleKpiSelection = (kpiId) => {
    setSelectedKpiIds((prev) => {
      const next = new Set(prev);
      if (next.has(kpiId)) next.delete(kpiId);
      else next.add(kpiId);
      return next;
    });
  };

  const handleExportJson = () => {
    if (!wireframeData?.story) return;
    const payload = {
      story: wireframeData.story,
      filters: wireframeData.filters,
      validation: wireframeData.validation,
      kpis: kpiResponse?.kpis,
      llm_isolation: kpiResponse?.llm_isolation,
      note: 'Simulated preview data intentionally excluded from wireframe JSON blueprint.',
    };
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
    const a = document.createElement('a');
    a.href = dataStr;
    a.download = `${selectedModelId}_demo_wireframe.json`;
    a.click();
  };

  // Full-bleed SAP Analytics Cloud 10-dashboard layout on Step 6
  if (activeStep === 6 && wireframeData) {
    return (
      <SacSalesDashboard
        classifiedModel={classifiedModel}
        previewData={previewData}
        kpiResponse={kpiResponse}
        wireframeData={wireframeData}
        onBackToWorkflow={() => setActiveStep(5)}
        onExportJson={handleExportJson}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      <div className="dashboard-pane" style={{ padding: '1.25rem 1.75rem' }}>
        {/* Stepper Header */}
        <div className="demo-stepper">
          {STEPS.map((s, idx) => {
            const Icon = s.icon;
            const isActive = activeStep === s.id;
            const isDone = maxReachedStep > s.id || (s.id === 6 && !!wireframeData);
            const isClickable = s.id <= maxReachedStep;
            return (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', flex: idx < STEPS.length - 1 ? 1 : 'none' }}>
                <button
                  type="button"
                  className={`demo-step-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                  onClick={() => isClickable && setActiveStep(s.id)}
                  disabled={!isClickable}
                >
                  <span className="demo-step-num">
                    {isDone && !isActive ? <CheckCircle2 size={14} /> : s.id}
                  </span>
                  <Icon size={14} />
                  <span className="demo-step-title">{s.title}</span>
                </button>
                {idx < STEPS.length - 1 && <div className={`demo-step-line ${maxReachedStep > s.id ? 'done' : ''}`} />}
              </div>
            );
          })}
        </div>

        {/* Status / Error Notifications */}
        {error && (
          <div className="error-banner" style={{ marginBottom: '1rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {loading && (
          <div className="demo-loading-bar">
            <Loader2 size={18} className="spin" color="#0C447C" />
            <span>{loadingLabel}</span>
          </div>
        )}

        {/* STEP 1: SELECT SAMPLE MODEL */}
        {activeStep === 1 && (
          <div className="demo-card">
            <div className="demo-card-header">
              <div>
                <h3><Database size={18} color="#0C447C" /> Step 1: Select Sample SAP Datasphere Analytical Model</h3>
                <p className="demo-subtitle">
                  Demo Mode works completely without SAP OAuth credentials. All measures, dimensions, additivity rules, KPIs, and wireframes are discovered dynamically from the model metadata.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span className="source-badge gemini">No SAP OAuth Required</span>
                <span className={`source-badge ${demoStatus?.gemini_configured ? 'gemini' : 'fallback'}`}>
                  {demoStatus?.gemini_configured ? 'Gemini API Ready' : 'LLM Key Optional (Metadata Fallback)'}
                </span>
              </div>
            </div>

            {models.length === 0 && !error && (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                <Loader2 size={24} className="spin" />
                <p style={{ marginTop: '8px' }}>Discovering sample analytical models...</p>
              </div>
            )}

            <div className="model-selector-grid">
              {models.map((m) => {
                const selected = m.model_id === selectedModelId;
                return (
                  <div
                    key={m.model_id}
                    className={`model-card ${selected ? 'selected' : ''}`}
                    onClick={() => {
                      if (m.model_id !== selectedModelId) {
                        setSelectedModelId(m.model_id);
                        resetDownstream();
                      }
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: '#0C447C', letterSpacing: '0.04em' }}>
                          SAP Datasphere Sample AM
                        </div>
                        <h4 style={{ margin: '4px 0', fontSize: '1.08rem', color: '#0f172a' }}>{m.display_name}</h4>
                        <code className="code-pill">{m.space_id} / {m.model_id}</code>
                      </div>
                      {selected && <CheckCircle2 size={22} color="#0C447C" />}
                    </div>
                    <p style={{ fontSize: '0.84rem', color: '#475569', margin: '12px 0' }}>
                      {m.description || 'Sample SAP Datasphere Analytical Model (OData v4 EDMX metadata).'}
                    </p>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.76rem' }}>
                      <span className="dim-chip">{m.field_count ?? '?'} Metadata Fields</span>
                      <span className="dim-chip">{m.relationship_count ?? '?'} Relationships</span>
                      <span className="dim-chip">Source: {m.source_type}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="isolation-banner" style={{ marginTop: '16px' }}>
              <ShieldCheck size={18} style={{ flexShrink: 0 }} />
              <div style={{ fontSize: '0.82rem' }}>
                <strong>Privacy-First Architecture:</strong> Simulated preview records are generated locally in Python for display & cross-filtering only and are <strong>strictly excluded from Gemini prompts</strong>. Future S/4HANA CDS support sits behind a separate adapter contract.
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '20px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-toggle"
                onClick={handleExtractMetadata}
                disabled={loading || !selectedModelId}
              >
                Extract Metadata <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="btn-generate"
                onClick={handleRunFullWorkflow}
                disabled={loading || !selectedModelId}
              >
                {loading ? <Loader2 size={17} className="spin" /> : <Play size={17} />}
                Run Full Demo Workflow
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: EXTRACT METADATA */}
        {activeStep === 2 && (
          <div>
            <MetadataExplorer mode="extracted" extractedMetadata={extractedMetadata} />
            <div className="step-footer-actions">
              <button type="button" className="btn-toggle" onClick={() => setActiveStep(1)}>← Back</button>
              <button type="button" className="btn-generate" onClick={handleClassify} disabled={loading}>
                Auto-Classify Fields <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: AUTOMATIC CLASSIFICATION */}
        {activeStep === 3 && (
          <div>
            <MetadataExplorer mode="classified" classifiedModel={classifiedModel} />
            <div className="step-footer-actions">
              <button type="button" className="btn-toggle" onClick={() => setActiveStep(2)}>← Back</button>
              <button type="button" className="btn-generate" onClick={() => handlePreviewData(previewSeed)} disabled={loading}>
                Generate 250 Simulated Records <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: LOCAL DATA PREVIEW */}
        {activeStep === 4 && (
          <div>
            <SimulatedDataGrid
              previewData={previewData}
              onRegenerate={() => handlePreviewData(previewSeed + 1)}
              loading={loading}
            />
            <div className="step-footer-actions">
              <button type="button" className="btn-toggle" onClick={() => setActiveStep(3)}>← Back</button>
              <button type="button" className="btn-generate" onClick={handleRecommendKpis} disabled={loading}>
                <Sparkles size={16} /> Recommend 5–6 KPIs (Metadata Only) <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: AI KPI RECOMMENDATIONS */}
        {activeStep === 5 && (
          <div>
            <KpiRecommendationsPanel
              kpiResponse={kpiResponse}
              selectedKpiIds={selectedKpiIds}
              onToggleKpi={toggleKpiSelection}
              onGenerateWireframe={() => handleGenerateWireframe()}
              isGenerating={loading}
            />
            <div className="step-footer-actions">
              <button type="button" className="btn-toggle" onClick={() => setActiveStep(4)}>← Back</button>
              <button type="button" className="btn-toggle" onClick={handleRecommendKpis} disabled={loading}>
                <RotateCcw size={15} /> Re-run KPI Analysis
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default DemoModeWorkspace;
