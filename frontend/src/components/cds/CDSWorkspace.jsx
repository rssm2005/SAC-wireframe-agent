import { useState, useEffect } from 'react';
import axios from 'axios';
import {
  Database, Sparkles, LayoutDashboard, Layers, CheckCircle2, Loader2, AlertCircle,
} from 'lucide-react';
import MultiModelWorkspace from './MultiModelWorkspace';
import ModelRecommendationsPanel from './ModelRecommendationsPanel';
import MyDashboardWorkspace from './MyDashboardWorkspace';
import GeneratedDashboardsView from './GeneratedDashboardsView';
import KPIEditorDrawer from './KPIEditorDrawer';
import CustomKPIModal from './CustomKPIModal';
import CustomChartModal from './CustomChartModal';
import LLMBlueprintDashboard from './LLMBlueprintDashboard';
import '../sac/sacDashboard.css';

const STEPS = [
  { id: 1, title: 'CDS Model Workspace', icon: Database },
  { id: 2, title: 'Model Recommendations', icon: Sparkles },
  { id: 3, title: 'My Dashboard Workspace', icon: Layers },
  { id: 4, title: 'Generated Dashboards', icon: LayoutDashboard },
];

const CDSWorkspace = ({ apiBase = '', onDashboardActiveChange }) => {
  const [activeStep, setActiveStep] = useState(1);
  const [maxReachedStep, setMaxReachedStep] = useState(1);
  const [status, setStatus] = useState(null);
  const [catalogViews, setCatalogViews] = useState([]);
  const [businessAreas, setBusinessAreas] = useState([]);
  const [search, setSearch] = useState('');
  const [businessArea, setBusinessArea] = useState('all');

  const [selectedModelIds, setSelectedModelIds] = useState([]);
  const [preloadedModels, setPreloadedModels] = useState({});
  const [activePreviewId, setActivePreviewId] = useState(null);
  const [activeSubTab, setActiveSubTab] = useState('catalog'); // catalog | metadata | preview
  const [modelAnalyses, setModelAnalyses] = useState({});
  const [analyzingIds, setAnalyzingIds] = useState(new Set());
  const [relationships, setRelationships] = useState([]);
  const [acceptedRelIds, setAcceptedRelIds] = useState(new Set());

  const [acceptedKpiIdsByModel, setAcceptedKpiIdsByModel] = useState({});
  const [acceptedChartIdsByModel, setAcceptedChartIdsByModel] = useState({});
  const [dashboards, setDashboards] = useState([]);
  const [generatedDashboards, setGeneratedDashboards] = useState([]);

  const [editingKpiCtx, setEditingKpiCtx] = useState(null); // { modelId, scoredKpi }
  const [customKpiModelId, setCustomKpiModelId] = useState(null);
  const [customChartModelId, setCustomChartModelId] = useState(null);

  const [error, setError] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [llmBlueprint, setLlmBlueprint] = useState(null);
  const [isDesigningLlm, setIsDesigningLlm] = useState(false);

  const [privacyPolicy, setPrivacyPolicy] = useState({
    mask_customer_ids: true,
    mask_employee_ids: true,
    mask_document_ids: true,
    exclude_sensitive_fields: true,
    allow_llm_statistical_profile: true,
    allow_raw_rows_to_llm: false,
    admin_approved_for_llm: false,
  });

  useEffect(() => {
    if (onDashboardActiveChange) {
      onDashboardActiveChange((activeStep === 4 && generatedDashboards.length > 0) || Boolean(llmBlueprint));
    }
    return () => {
      if (onDashboardActiveChange) onDashboardActiveChange(false);
    };
  }, [activeStep, generatedDashboards, llmBlueprint, onDashboardActiveChange]);

  useEffect(() => {
    let cancelled = false;
    const loadCatalog = async () => {
      try {
        const [statusRes, viewsRes] = await Promise.all([
          axios.get(`${apiBase}/api/v1/cds/status`),
          axios.get(`${apiBase}/api/v1/cds/views`, {
            params: { search: search || undefined, business_area: businessArea !== 'all' ? businessArea : undefined },
          }),
        ]);
        if (cancelled) return;
        setStatus(statusRes.data);
        const list = viewsRes.data?.views || [];
        setCatalogViews(list);
        setBusinessAreas(viewsRes.data?.business_areas || []);
      } catch (err) {
        if (!cancelled) setError(`Unable to load SAP CDS Views (${err.message}).`);
      }
    };
    loadCatalog();
    return () => { cancelled = true; };
  }, [apiBase, search, businessArea]);

  const markStep = (step) => {
    setActiveStep(step);
    setMaxReachedStep((prev) => Math.max(prev, step));
  };

  const handleLoadMetadata = async (rawModelId) => {
    const modelId = (rawModelId || '').trim().toUpperCase();
    if (!modelId) return;
    setActivePreviewId(modelId);
    setActiveSubTab('metadata');
    setPreloadedModels((prev) => ({
      ...prev,
      [modelId]: {
        ...(prev[modelId] || {}),
        loadingMetadata: true,
        metadataError: null,
      },
    }));
    try {
      const metaRes = await axios.get(`${apiBase}/api/metadata/${encodeURIComponent(modelId)}`);
      const metadata = metaRes.data;
      setPreloadedModels((prev) => {
        const cur = prev[modelId] || {};
        const ready = Boolean(metadata && cur.data && !cur.dataError);
        return {
          ...prev,
          [modelId]: {
            ...cur,
            loadingMetadata: false,
            metadata,
            metadataLoaded: true,
            metadataError: null,
            ready,
          },
        };
      });
    } catch (mErr) {
      const payload = mErr.response?.data;
      const msg = payload?.detail
        ? `${payload.detail}${payload.url ? ` (URL: ${payload.url})` : ''}`
        : mErr.message;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingMetadata: false,
          metadataLoaded: false,
          metadataError: msg,
          ready: false,
        },
      }));
    }
  };

  const handleLoadPreview = async (rawModelId, paramOverrides = null) => {
    const modelId = (rawModelId || '').trim().toUpperCase();
    if (!modelId) return;
    setActivePreviewId(modelId);
    setActiveSubTab('preview');
    setPreloadedModels((prev) => ({
      ...prev,
      [modelId]: {
        ...(prev[modelId] || {}),
        loadingData: true,
        dataError: null,
      },
    }));
    try {
      const existingParams = paramOverrides ?? (preloadedModels[modelId]?.paramValues || {});
      const hasParams = Object.values(existingParams).some((v) => v !== null && String(v).trim() !== '');
      const dataRes = await axios.get(`${apiBase}/api/data/${encodeURIComponent(modelId)}`, {
        params: {
          top: 20,
          ...(hasParams ? { params: JSON.stringify(existingParams) } : {}),
        },
      });
      const data = dataRes.data;
      setPreloadedModels((prev) => {
        const cur = prev[modelId] || {};
        const ready = Boolean(cur.metadataLoaded && cur.metadata && data);
        return {
          ...prev,
          [modelId]: {
            ...cur,
            loadingData: false,
            data,
            dataLoaded: true,
            dataError: null,
            paramValues: existingParams,
            ready,
          },
        };
      });
    } catch (dErr) {
      const payload = dErr.response?.data;
      const msg = payload?.detail
        ? `${payload.detail}${payload.url ? ` (URL: ${payload.url})` : ''}`
        : dErr.message;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingData: false,
          dataLoaded: false,
          dataError: msg,
          ready: false,
        },
      }));
    }
  };

  const handleUpdatePreloadParam = (modelId, paramName, value) => {
    setPreloadedModels((prev) => {
      const cur = prev[modelId] || {};
      return {
        ...prev,
        [modelId]: {
          ...cur,
          paramValues: {
            ...(cur.paramValues || {}),
            [paramName]: value,
          },
        },
      };
    });
  };

  const handleAddModel = (modelId) => {
    if (!preloadedModels[modelId]?.ready) return;
    setSelectedModelIds((prev) => (prev.includes(modelId) ? prev : [...prev, modelId]));
  };

  const handleRemoveModel = (modelId) => {
    setSelectedModelIds((prev) => prev.filter((id) => id !== modelId));
    setRelationships((prev) => prev.filter((r) => r.source_model !== modelId && r.target_model !== modelId));
  };

  const analyzeOneModel = async (modelId, policyOverride = privacyPolicy) => {
    setAnalyzingIds((prev) => new Set([...prev, modelId]));
    try {
      const res = await axios.post(`${apiBase}/api/v1/cds/analyze-model`, {
        model_id: modelId,
        actual_limit: 20,
        synthetic_count: 50,
        seed: 42,
        privacy_policy: policyOverride,
      });
      const data = res.data;
      setModelAnalyses((prev) => ({ ...prev, [modelId]: data }));
      setAcceptedKpiIdsByModel((prev) => ({
        ...prev,
        [modelId]: prev[modelId] || new Set((data.scored_kpis || []).map((s) => s.kpi.kpi_id)),
      }));
      setAcceptedChartIdsByModel((prev) => ({
        ...prev,
        [modelId]: prev[modelId] || new Set((data.recommended_charts || []).map((c) => c.chart_id)),
      }));
      return data;
    } finally {
      setAnalyzingIds((prev) => {
        const next = new Set(prev);
        next.delete(modelId);
        return next;
      });
    }
  };

  const handleAnalyzeAll = async () => {
    if (selectedModelIds.length === 0) return;
    setError(null);
    try {
      // Analyze each selected model independently (no cross-contamination)
      await Promise.all(selectedModelIds.map((mid) => analyzeOneModel(mid)));

      if (selectedModelIds.length >= 2) {
        const crossRes = await axios.post(`${apiBase}/api/v1/cds/cross-model-analysis`, {
          model_ids: selectedModelIds,
        });
        const rels = crossRes.data?.relationships || [];
        setRelationships(rels);
        setAcceptedRelIds(new Set(rels.filter((r) => r.validation_status === 'valid').map((r) => r.relationship_id)));
      } else {
        setRelationships([]);
        setAcceptedRelIds(new Set());
      }
      setMaxReachedStep((prev) => Math.max(prev, 3));
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
    }
  };

  const handleEnterCompose = () => {
    if (dashboards.length === 0) {
      // Pre-populate Option A (one dashboard per model) as an editable starting composition
      const init = selectedModelIds
        .filter((mid) => Boolean(modelAnalyses[mid]))
        .map((mid) => {
          const an = modelAnalyses[mid];
          const kSet = acceptedKpiIdsByModel[mid] || new Set();
          const cSet = acceptedChartIdsByModel[mid] || new Set();
          const widgets = [
            ...(an.scored_kpis || []).filter((s) => kSet.has(s.kpi.kpi_id)).map((s) => ({
              widget_id: `${mid}__${s.kpi.kpi_id}`,
              kind: 'kpi',
              source_model_id: mid,
              size: 'kpi',
              kpi: s.kpi,
              label: s.kpi.kpi_name,
            })),
            ...(an.recommended_charts || []).filter((c) => cSet.has(c.chart_id)).map((c) => ({
              widget_id: `${mid}__${c.chart_id}`,
              kind: 'chart',
              source_model_id: mid,
              size: 'third',
              chart: c,
              label: c.title,
            })),
          ];
          const shortName = an.package?.metadata?.display_name?.split('(')[0]?.trim() || mid;
          return {
            dashboard_id: `dash_${mid.toLowerCase()}`,
            name: `${shortName} Dashboard`,
            layout_mode: 'per_model',
            widgets,
          };
        });
      setDashboards(init);
    }
    markStep(3);
  };

  const handleGenerateDashboards = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      // Unify Wizard Step 3-4 onto the canonical LLMDashboardDesigner -> LLMBlueprintDashboard pipeline
      const modelIdsFromDashboards = Array.from(
        new Set(
          dashboards.flatMap((d) => (d.widgets || []).map((w) => w.source_model_id).filter(Boolean)),
        ),
      );
      const targetModelIds = modelIdsFromDashboards.length > 0 ? modelIdsFromDashboards : selectedModelIds;
      const actualByModel = {};
      const customKpis = [];
      targetModelIds.forEach((mid) => {
        const an = modelAnalyses[mid];
        if (an?.actual_rows) actualByModel[mid] = an.actual_rows;
        (an?.scored_kpis || []).forEach((s) => {
          if (s.is_custom) customKpis.push(s.kpi);
        });
      });
      const composedNames = dashboards.map((d) => d.name).filter(Boolean).join(', ');
      const res = await axios.post(`${apiBase}/api/v1/cds/llm-design-dashboard`, {
        model_ids: targetModelIds,
        custom_kpis: customKpis,
        actual_records_by_model: actualByModel,
        user_prompt: composedNames
          ? `Design the executive SAP Analytics Cloud dashboard covering: ${composedNames}.`
          : '',
      });
      setGeneratedDashboards([]);
      setLlmBlueprint(res.data);
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRunLlmDesigner = async () => {
    if (selectedModelIds.length === 0) return;
    setIsDesigningLlm(true);
    setError(null);
    try {
      const actualByModel = {};
      const customKpis = [];
      selectedModelIds.forEach((mid) => {
        const an = modelAnalyses[mid];
        if (an?.actual_rows) actualByModel[mid] = an.actual_rows;
        (an?.scored_kpis || []).forEach((s) => {
          if (s.is_custom) customKpis.push(s.kpi);
        });
      });
      const res = await axios.post(`${apiBase}/api/v1/cds/llm-design-dashboard`, {
        model_ids: selectedModelIds,
        custom_kpis: customKpis,
        actual_records_by_model: actualByModel,
      });
      setLlmBlueprint(res.data);
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
    } finally {
      setIsDesigningLlm(false);
    }
  };

  if (llmBlueprint) {
    return (
      <LLMBlueprintDashboard
        blueprint={llmBlueprint}
        modelAnalyses={modelAnalyses}
        onBack={() => setLlmBlueprint(null)}
      />
    );
  }

  if (activeStep === 4 && generatedDashboards.length > 0) {
    return (
      <GeneratedDashboardsView
        generatedDashboards={generatedDashboards}
        modelAnalyses={modelAnalyses}
        onBackToCompose={() => setActiveStep(3)}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      <div className="dashboard-pane" style={{ padding: '1.25rem 1.75rem' }}>
        <div className="demo-stepper">
          {STEPS.map((s, idx) => {
            const Icon = s.icon;
            const isActive = activeStep === s.id;
            const isDone = maxReachedStep > s.id || (s.id === 4 && generatedDashboards.length > 0);
            const isClickable = s.id <= maxReachedStep;
            return (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', flex: idx < STEPS.length - 1 ? 1 : 'none' }}>
                <button
                  type="button"
                  className={`demo-step-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                  onClick={() => isClickable && setActiveStep(s.id)}
                  disabled={!isClickable}
                >
                  <span className="demo-step-num">{isDone && !isActive ? <CheckCircle2 size={14} /> : s.id}</span>
                  <Icon size={14} />
                  <span className="demo-step-title">{s.title}</span>
                </button>
                {idx < STEPS.length - 1 && <div className={`demo-step-line ${maxReachedStep > s.id ? 'done' : ''}`} />}
              </div>
            );
          })}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                className="btn-generate"
                style={{ padding: '5px 12px', fontSize: '0.78rem' }}
                onClick={handleRunLlmDesigner}
                disabled={isDesigningLlm || selectedModelIds.length === 0}
              >
                {isDesigningLlm ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                AI Design Layout (LLM)
              </button>
            </div>
        </div>

        {error && (
          <div className="error-banner" style={{ marginBottom: '1rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {analyzingIds.size > 0 && (
          <div className="demo-loading-bar">
            <Loader2 size={18} className="spin" color="#1769C2" />
            <span>Independently analyzing {analyzingIds.size} CDS Consumption View(s)...</span>
          </div>
        )}

        {activeStep === 1 && (
          <MultiModelWorkspace
            status={status}
            catalogViews={catalogViews}
            businessAreas={businessAreas}
            search={search}
            onSearchChange={setSearch}
            businessArea={businessArea}
            onBusinessAreaChange={setBusinessArea}
            selectedModelIds={selectedModelIds}
            preloadedModels={preloadedModels}
            activePreviewId={activePreviewId}
            activeSubTab={activeSubTab}
            onSetActiveSubTab={setActiveSubTab}
            onSetActivePreviewId={setActivePreviewId}
            onLoadMetadata={handleLoadMetadata}
            onLoadPreview={handleLoadPreview}
            onUpdatePreloadParam={handleUpdatePreloadParam}
            onAddModel={handleAddModel}
            onRemoveModel={handleRemoveModel}
            modelAnalyses={modelAnalyses}
            analyzingIds={analyzingIds}
            relationships={relationships}
            acceptedRelIds={acceptedRelIds}
            onToggleRelationship={(relId) => {
              setAcceptedRelIds((prev) => {
                const next = new Set(prev);
                if (next.has(relId)) next.delete(relId);
                else next.add(relId);
                return next;
              });
            }}
            onAnalyzeAll={handleAnalyzeAll}
            onNextToReview={() => markStep(2)}
            privacyPolicy={privacyPolicy}
            onChangePrivacyPolicy={(nextPol) => {
              setPrivacyPolicy(nextPol);
            }}
            onReExtractModelData={(mid) => analyzeOneModel(mid, privacyPolicy)}
          />
        )}

        {activeStep === 2 && (
          <ModelRecommendationsPanel
            selectedModelIds={selectedModelIds}
            modelAnalyses={modelAnalyses}
            acceptedKpiIdsByModel={acceptedKpiIdsByModel}
            acceptedChartIdsByModel={acceptedChartIdsByModel}
            onToggleKpi={(mid, kpiId) => {
              setAcceptedKpiIdsByModel((prev) => {
                const next = new Set(prev[mid] || []);
                if (next.has(kpiId)) next.delete(kpiId);
                else next.add(kpiId);
                return { ...prev, [mid]: next };
              });
            }}
            onToggleChart={(mid, chId) => {
              setAcceptedChartIdsByModel((prev) => {
                const next = new Set(prev[mid] || []);
                if (next.has(chId)) next.delete(chId);
                else next.add(chId);
                return { ...prev, [mid]: next };
              });
            }}
            onEditKpi={(mid, scoredKpi) => setEditingKpiCtx({ modelId: mid, scoredKpi })}
            onOpenCustomKpi={(mid) => setCustomKpiModelId(mid)}
            onOpenCustomChart={(mid) => setCustomChartModelId(mid)}
            onUpdateChart={(mid, chartId, patch) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [mid]: {
                  ...prev[mid],
                  recommended_charts: prev[mid].recommended_charts.map((c) => (c.chart_id === chartId ? { ...c, ...patch } : c)),
                },
              }));
            }}
            onRemoveChart={(mid, chartId) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [mid]: {
                  ...prev[mid],
                  recommended_charts: prev[mid].recommended_charts.filter((c) => c.chart_id !== chartId),
                },
              }));
            }}
            onMoveKpi={(mid, idx, dir) => {
              setModelAnalyses((prev) => {
                const list = [...(prev[mid]?.scored_kpis || [])];
                const t = idx + dir;
                if (t < 0 || t >= list.length) return prev;
                const [moved] = list.splice(idx, 1);
                list.splice(t, 0, moved);
                return { ...prev, [mid]: { ...prev[mid], scored_kpis: list } };
              });
            }}
            onMoveChart={(mid, idx, dir) => {
              setModelAnalyses((prev) => {
                const list = [...(prev[mid]?.recommended_charts || [])];
                const t = idx + dir;
                if (t < 0 || t >= list.length) return prev;
                const [moved] = list.splice(idx, 1);
                list.splice(t, 0, moved);
                return { ...prev, [mid]: { ...prev[mid], recommended_charts: list } };
              });
            }}
            onNextToCompose={handleEnterCompose}
          />
        )}

        {activeStep === 3 && (
          <MyDashboardWorkspace
            selectedModelIds={selectedModelIds}
            modelAnalyses={modelAnalyses}
            acceptedKpiIdsByModel={acceptedKpiIdsByModel}
            acceptedChartIdsByModel={acceptedChartIdsByModel}
            dashboards={dashboards}
            onSetDashboards={setDashboards}
            onGenerateDashboards={handleGenerateDashboards}
            isGenerating={isGenerating}
          />
        )}

        {editingKpiCtx && (
          <KPIEditorDrawer
            key={editingKpiCtx.scoredKpi?.kpi?.kpi_id}
            open={true}
            scoredKpi={editingKpiCtx.scoredKpi}
            classifiedModel={modelAnalyses[editingKpiCtx.modelId]?.classified_model}
            actualRecords={modelAnalyses[editingKpiCtx.modelId]?.actual_rows || []}
            apiBase={apiBase}
            onSave={(updated) => {
              const mid = editingKpiCtx.modelId;
              setModelAnalyses((prev) => ({
                ...prev,
                [mid]: {
                  ...prev[mid],
                  scored_kpis: prev[mid].scored_kpis.map((s) => (s.kpi.kpi_id === updated.kpi.kpi_id ? updated : s)),
                },
              }));
              setEditingKpiCtx(null);
            }}
            onCancel={() => setEditingKpiCtx(null)}
          />
        )}

        {customKpiModelId && (
          <CustomKPIModal
            open={true}
            classifiedModel={modelAnalyses[customKpiModelId]?.classified_model}
            actualRecords={modelAnalyses[customKpiModelId]?.actual_rows || []}
            apiBase={apiBase}
            onCreate={(newKpi) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [customKpiModelId]: {
                  ...prev[customKpiModelId],
                  scored_kpis: [newKpi, ...(prev[customKpiModelId]?.scored_kpis || [])],
                },
              }));
              setAcceptedKpiIdsByModel((prev) => ({
                ...prev,
                [customKpiModelId]: new Set([...(prev[customKpiModelId] || []), newKpi.kpi.kpi_id]),
              }));
            }}
            onClose={() => setCustomKpiModelId(null)}
          />
        )}

        {customChartModelId && (
          <CustomChartModal
            open={true}
            classifiedModel={modelAnalyses[customChartModelId]?.classified_model}
            apiBase={apiBase}
            onCreate={(newChart) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [customChartModelId]: {
                  ...prev[customChartModelId],
                  recommended_charts: [newChart, ...(prev[customChartModelId]?.recommended_charts || [])],
                },
              }));
              setAcceptedChartIdsByModel((prev) => ({
                ...prev,
                [customChartModelId]: new Set([...(prev[customChartModelId] || []), newChart.chart_id]),
              }));
            }}
            onClose={() => setCustomChartModelId(null)}
          />
        )}
      </div>
    </div>
  );
};

export default CDSWorkspace;
