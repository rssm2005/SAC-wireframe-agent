import asyncio
import concurrent.futures
import hashlib
import json
from typing import List
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from rich.console import Console
from rich.panel import Panel

import config
from utils.models import (
    SimulateDriftRequest, StoryResponse, DriftResponse,
    RecommendChartsRequest, RecommendChartsResponse, ChartSelectionRequest,
    DemoModelRequest, DemoPreviewDataRequest, DemoWireframeRequest,
    CDSViewRequest, CDSDataExtractionRequest, CDSUnderstandRequest,
    CDSRecommendKpisRequest, CDSValidateKpiRequest, CDSWireframeRequest,
    CDSAnalyzeModelRequest, CDSCrossModelRequest, CDSValidateChartRequest,
    CDSGenerateDashboardsRequest, CDSLLMDesignRequest,
)
from adapters import DatasphereSampleAdapter, CDSConsumptionViewAdapter, CDSMetadataExtractionService
from agents.profiler import profile_fields, build_shape
from agents.selector import select_charts
from agents.classifier import classify_model
from agents.data_generator import generate_simulated_preview
from agents.kpi_recommender import recommend_kpis, KpiRecommendation
from agents.wireframe_builder import build_demo_wireframe
from agents.cds_data_service import (
    CDSDataPreviewService,
    SyntheticBusinessDataGenerator,
    LlmDataSharingPolicy,
    DataLineageSummary,
)
from agents.cds_understanding import CDSDataUnderstandingEngine
from agents.kpi_scoring import (
    KPIRecommendationScorer,
    KPIDefinitionValidator,
    CustomKPIService,
    CustomKpiInput,
)
from agents.sac_blueprint_generator import SACBlueprintGenerator
from agents.cds_multi_model import (
    ChartRecommendationService,
    CrossModelAnalyzer,
    CrossModelRelationship,
    MultiDashboardGenerator,
    UserDashboardConfig,
)
from agents.llm_dashboard_designer import LLMDashboardDesigner
from utils.sac_visualization_registry import REGISTRY_VERSION as SAC_REGISTRY_VERSION
from utils.design import load_guidelines, style_for_chart, check_accessibility
from agents.builder import build_widget_payload, build_story_payload
from agents.drift import find_missing_fields, propose_repairs, triage, apply_repair
from clients import sap_client

app = FastAPI(
    title="Junior SAC Agent API",
    description="Automated BI Developer Agent for SAP Datasphere to SAC",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

console = Console()

@app.on_event("startup")
async def startup_event():
    console.print(Panel.fit("[bold green]Junior SAC Agent API Started[/bold green]\nReady to receive BDC metadata and generate SAC stories."))

@app.get("/")
def health_check():
    return {"status": "Agent is running and ready."}

@app.post("/api/v1/recommend-charts")
async def recommend_charts(req: RecommendChartsRequest):
    model_ids_str = ", ".join([f"{m.space_id}/{m.model_id}" for m in req.models])
    console.print(Panel(f"[bold cyan]=== New Real-Time Request: Recommend Charts for {model_ids_str} ===[/bold cyan]"))
    
    async def generate():
        yield "data: " + json.dumps({"status": f"Connecting to SAP Datasphere for {len(req.models)} models...", "step": 1, "total": 4}) + "\n\n"
        
        from agents.data_generator import generate_mock_dataset, generate_fallback_from_metadata
        
        shapes = []
        all_metadata_dicts = {"dimensions": {}, "measures": {}}
        all_mock_datasets = {}
        
        def fetch_for_model(m):
            console.print(f"[cyan]0. Fetching Live Metadata from SAP Datasphere ({m.space_id}/{m.model_id})...[/cyan]")
            metadata = sap_client.fetch_datasphere_metadata(m.space_id, m.model_id)
            if not metadata:
                return None
            
            fields = profile_fields(metadata)
            
            field_output = [f"\n[cyan]1. Profiling BDC metadata for {m.model_id}...[/cyan]"]
            for f in fields:
                field_output.append(f"  {f.name:<20} role={f.role.value:<10} type={f.data_type}")
            console.print("\n".join(field_output))
                
            console.print(f"\n[cyan]1.5 Fetching Live Data Preview for {m.model_id}...[/cyan]")
            live_data = sap_client.fetch_live_data_preview(m.space_id, m.model_id, limit=10)
            if not live_data:
                console.print(f"[yellow]ℹ️ Live data unavailable for {m.model_id}. Generating 10 mock preview rows from metadata fallback...[/yellow]")
                live_data = generate_fallback_from_metadata(fields, num_rows=10)

            shape = build_shape(fields, live_data_preview=live_data)
            shape.model_id = m.model_id

            avail_dims = [f.technical_name for f in fields if f.role.value in ("dimension", "time")]
            avail_meas = [f.technical_name for f in fields if f.role.value == "measure"]

            mock_ds = generate_mock_dataset(fields, live_data, num_rows=20)
            return {
                "model_id": m.model_id,
                "shape": shape,
                "dims": avail_dims,
                "meas": avail_meas,
                "mock_ds": mock_ds
            }

        yield "data: " + json.dumps({"status": "Fetching and Profiling all metadata in parallel...", "step": 2, "total": 4}) + "\n\n"
        
        results = []
        loop = asyncio.get_running_loop()
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(5, max(1, len(req.models)))) as executor:
            futures = [loop.run_in_executor(executor, fetch_for_model, m) for m in req.models]
            completed = 0
            for coro in asyncio.as_completed(futures):
                res = await coro
                completed += 1
                if res:
                    results.append(res)
                    yield "data: " + json.dumps({"status": f"Fetched metadata for {res['model_id']} ({completed}/{len(req.models)})...", "step": 2, "total": 4}) + "\n\n"
                    
        if not results:
            yield "data: " + json.dumps({"error": "Failed to fetch metadata for any of the requested models. Check .env configuration and logs."}) + "\n\n"
            return
            
        for res in results:
            shapes.append(res["shape"])
            all_metadata_dicts["dimensions"][res["model_id"]] = res["dims"]
            all_metadata_dicts["measures"][res["model_id"]] = res["meas"]
            if res["mock_ds"]:
                all_mock_datasets[res["model_id"]] = res["mock_ds"]

        yield "data: " + json.dumps({"status": "Agentic LLM deeply analyzing data and charting optimal dashboard...", "step": 3, "total": 4}) + "\n\n"

        console.print("\n[cyan]2. Chart selection (Multi-Widget Blueprint) for multiple models...[/cyan]")
        recs = await asyncio.to_thread(select_charts, shapes)
        
        yield "data: " + json.dumps({"status": "Aggregating dynamic realistic mock dataset for UI preview...", "step": 4, "total": 4}) + "\n\n"
        
        final_response = RecommendChartsResponse(
            recommendations=recs,
            metadata=all_metadata_dicts,
            mock_dataset=all_mock_datasets
        )
        
        resp_dict = final_response.dict() if hasattr(final_response, "dict") else final_response.model_dump()
        yield "data: " + json.dumps({"result": resp_dict}) + "\n\n"

    return StreamingResponse(
        generate(), 
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

@app.post("/api/v1/generate-story", response_model=StoryResponse)
def generate_story(req: ChartSelectionRequest):
    console.print(Panel(f"[bold cyan]=== New Real-Time Request: Generate Story for {req.space_id}/{req.model_id} ===[/bold cyan]"))
    
    model_id = req.model_id
    recs = req.selected_recommendations
    
    widgets = []
    kpi_widgets = []
    guidelines = load_guidelines()
    
    for i, rec in enumerate(recs):
        console.print(f"  [bold yellow]Widget {i+1}: {rec.chart_type} (confidence={rec.confidence})[/bold yellow]")
        console.print(f"  rationale: {rec.rationale}")
        
        # 3. Applying design guidelines
        style = style_for_chart(rec, guidelines)
        issues = check_accessibility(style, guidelines)
        if issues:
            console.print(f"  [bold red]accessibility issues:[/bold red] {issues}")
            
        widget_id = f"w_{i}_{rec.chart_type}"
        actual_model_id = rec.source_model if rec.source_model else model_id
        widget_payload = build_widget_payload(widget_id, rec, style, model_id=actual_model_id)
        
        if rec.chart_type in ("numeric_point", "kpi_card"):
            kpi_widgets.append(widget_payload)
        else:
            widgets.append(widget_payload)
            
    # 4. Generate declarative story
    console.print("\n[cyan]4. Generating SAC Story JSON...[/cyan]")
    digest = hashlib.sha1("|".join(r.chart_type for r in recs).encode("utf-8")).hexdigest()[:8]
    story_id = f"story_{model_id.lower()}_{digest}"
    story_payload = build_story_payload(
        story_id,
        f"Auto Dashboard: {model_id}",
        widgets,
        max_widgets_per_page=4,
        kpis=kpi_widgets
    )

    console.print("[bold green]Story document generation complete (not published to SAC).[/bold green]")
    return StoryResponse(status="document_ready", story=story_payload)

@app.post("/api/v1/simulate-drift", response_model=DriftResponse)
def simulate_drift(request: SimulateDriftRequest):
    console.print(Panel("[bold magenta]=== New Request: Simulate Schema Drift ===[/bold magenta]"))
    
    old_fields = profile_fields(request.old_metadata)
    new_fields = profile_fields(request.new_metadata)

    console.print("[magenta]1. Finding missing fields...[/magenta]")
    missing = find_missing_fields(old_fields, new_fields)
    missing_names = [f.technical_name for f in missing]
    console.print(f"  Missing fields: [bold red]{missing_names}[/bold red]")

    console.print("\n[magenta]2. Proposing repairs...[/magenta]")
    proposals = propose_repairs(missing, new_fields)
    auto, review = triage(proposals)

    auto_dicts = []
    for p in auto:
        console.print(f"  [bold green]Auto-repair candidate:[/bold green] {p.old_field.technical_name} -> {p.new_field.technical_name} (confidence {p.confidence})")
        auto_dicts.append({"old": p.old_field.technical_name, "new": p.new_field.technical_name, "confidence": p.confidence})
        
    review_dicts = []
    for p in review:
        console.print(f"  [bold yellow]Needs human review:[/bold yellow] {p.old_field.technical_name} -> {p.new_field.technical_name} (confidence {p.confidence})")
        review_dicts.append({"old": p.old_field.technical_name, "new": p.new_field.technical_name, "confidence": p.confidence})

    # For demo purposes, we will mock a basic story payload to apply repairs to
    mock_story = {
        "version": 1,
        "pages": [{
            "widgets": [{
                "bindings": {
                    "dimensions": missing_names,
                    "measures": []
                }
            }]
        }]
    }

    console.print("\n[magenta]3. Applying auto-repairs...[/magenta]")
    for repair in auto:
        mock_story = apply_repair(mock_story, repair)
        console.print(f"  Applied repair for {repair.old_field.technical_name}")

    console.print("[bold green]Drift Analysis Complete![/bold green]")
    return DriftResponse(
        status="success",
        missing_fields=missing_names,
        auto_repaired=auto_dicts,
        needs_review=review_dicts,
        story_version=mock_story.get("version", 1),
        repair_log=mock_story.get("repairLog")
    )

# ============================================================================
# Demo Mode Endpoints (Works without SAP OAuth credentials)
# ============================================================================

demo_adapter = DatasphereSampleAdapter()


def _extract_and_classify(model_id: str, space_id: str = None):
    try:
        extracted = demo_adapter.extract_metadata(model_id=model_id, space_id=space_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse sample model '{model_id}': {exc}")
    classified = classify_model(extracted)
    return extracted, classified


@app.get("/api/v1/demo/status")
def demo_status():
    return {
        "demo_mode_available": True,
        "requires_sap_oauth": False,
        "gemini_configured": bool(config.GEMINI_API_KEY or config.GEMINI_API_KEY_2),
        "fallback_llm_configured": bool(config.GROQ_API_KEY or config.OPENROUTER_API_KEY),
        "sample_adapter": demo_adapter.source_type,
        "future_adapters": ["s4hana_cds (placeholder)"],
    }


@app.get("/api/v1/demo/sac-registry")
def demo_sac_registry():
    from utils.sac_visualization_registry import get_registry_catalog
    return get_registry_catalog()


@app.get("/api/v1/demo/models")
def demo_list_models():
    models = demo_adapter.list_models()
    return {
        "models": [m.model_dump() for m in models],
        "source_type": demo_adapter.source_type,
        "requires_sap_oauth": False,
    }


@app.post("/api/v1/demo/extract-metadata")
def demo_extract_metadata(req: DemoModelRequest):
    try:
        extracted = demo_adapter.extract_metadata(model_id=req.model_id, space_id=req.space_id)
        return extracted.model_dump()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Metadata extraction failed: {exc}")


@app.post("/api/v1/demo/classify")
def demo_classify(req: DemoModelRequest):
    _, classified = _extract_and_classify(req.model_id, req.space_id)
    return classified.model_dump()


@app.post("/api/v1/demo/preview-data")
def demo_preview_data(req: DemoPreviewDataRequest):
    _, classified = _extract_and_classify(req.model_id, req.space_id)
    rows = generate_simulated_preview(classified, num_rows=req.num_rows, seed=req.seed)
    columns = [
        {
            "technical_name": f.technical_name,
            "label": f.label,
            "data_type": f.data_type,
            "role": f.role.value,
            "additivity": f.additivity.value if f.additivity else None,
            "dimension_category": f.dimension_category.value if f.dimension_category else None,
            "semantic_type": f.semantic_type,
            "unit": f.unit,
            "currency_field": f.currency_field,
            "unit_field": f.unit_field,
        }
        for f in classified.fields
        if not f.is_hidden
    ]
    return {
        "model_id": classified.model_id,
        "is_simulated": True,
        "llm_isolated": True,
        "disclaimer": f"SIMULATED DEMO DATA — {len(rows)} locally generated records for preview and cross-filtering only. Never sent to Gemini or any LLM.",
        "row_count": len(rows),
        "columns": columns,
        "rows": rows,
    }


@app.post("/api/v1/demo/recommend-kpis")
async def demo_recommend_kpis(req: DemoModelRequest):
    # Strictly metadata-only: simulated preview rows are never generated or passed here.
    _, classified = _extract_and_classify(req.model_id, req.space_id)
    result = await asyncio.to_thread(recommend_kpis, classified, 5, 6)
    return result.model_dump()


@app.post("/api/v1/demo/generate-wireframe")
def demo_generate_wireframe(req: DemoWireframeRequest):
    _, classified = _extract_and_classify(req.model_id, req.space_id)
    validated_kpis: List[KpiRecommendation] = []
    if req.selected_kpis:
        for item in req.selected_kpis:
            try:
                validated_kpis.append(KpiRecommendation(**item))
            except Exception as exc:
                raise HTTPException(status_code=422, detail=f"Invalid KPI specification: {exc}")
    else:
        kpi_resp = recommend_kpis(classified, target_min=5, target_max=6)
        validated_kpis = kpi_resp.kpis

    wireframe = build_demo_wireframe(classified, validated_kpis)
    return {
        **wireframe.model_dump(),
        "available_metadata": {
            "dimensions": {classified.model_id: [d.technical_name for d in classified.dimensions if not d.is_hidden]},
            "measures": {classified.model_id: [m.technical_name for m in classified.kpi_suitable_measures]},
        },
    }


cds_chart_recommender = ChartRecommendationService()
cds_cross_analyzer = CrossModelAnalyzer()
cds_multi_dash_gen = MultiDashboardGenerator()


@app.post("/api/v1/cds/analyze-model")
async def cds_analyze_single_model(req: CDSAnalyzeModelRequest):
    """Independent end-to-end analysis for ONE CDS Consumption View."""
    pkg, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    policy = LlmDataSharingPolicy(**req.privacy_policy) if req.privacy_policy else LlmDataSharingPolicy()

    actual_rows, origin, is_live = cds_preview_service.retrieve_actual_records(
        classified, limit=req.actual_limit, seed=req.seed
    )
    privacy_report = cds_preview_service.apply_privacy_policy(actual_rows, classified, policy)
    synthetic_rows = cds_synth_generator.generate_from_actual(
        actual_rows, classified, count=req.synthetic_count, seed=req.seed
    )
    exploratory_rows = [*actual_rows, *synthetic_rows]

    lineage = DataLineageSummary(
        actual_count=len(actual_rows),
        synthetic_count=len(synthetic_rows),
        total_exploratory_count=len(exploratory_rows),
        data_origin=origin,
        is_live_sap=is_live,
        seed=req.seed,
        actual_disclaimer=(
            f"LIVE SAP S/4HANA DATA — {len(actual_rows)} actual records."
            if is_live
            else f"LOCAL CDS REFERENCE ACTUALS — {len(actual_rows)} reference records for {classified.model_id} (not live SAP production data)."
        ),
    )

    columns = [
        {
            "technical_name": f.technical_name,
            "label": f.label,
            "data_type": f.data_type,
            "role": f.role.value,
            "additivity": f.additivity.value if f.additivity else None,
            "dimension_category": f.dimension_category.value if f.dimension_category else None,
            "semantic_type": f.semantic_type,
            "unit": f.unit,
            "currency_field": f.currency_field,
            "unit_field": f.unit_field,
        }
        for f in classified.fields
        if not f.is_hidden
    ]

    understanding = cds_understanding_engine.analyze(classified, actual_rows, lineage_scope="actual_only")
    kpi_resp = await asyncio.to_thread(recommend_kpis, classified, 5, 6)
    scored_kpis = cds_kpi_scorer.score_all(kpi_resp.kpis, classified, understanding, actual_rows)
    recommended_charts = cds_chart_recommender.recommend(classified, understanding, max_charts=6)

    return {
        "model_id": classified.model_id,
        "package": pkg.model_dump(),
        "classified_model": classified.model_dump(),
        "columns": columns,
        "actual_rows": actual_rows,
        "synthetic_rows": synthetic_rows,
        "exploratory_rows": exploratory_rows,
        "lineage": lineage.model_dump(),
        "privacy": privacy_report,
        "understanding": understanding.model_dump(),
        "scored_kpis": [s.model_dump() for s in scored_kpis],
        "recommended_charts": [c.model_dump() for c in recommended_charts],
        "generation_source": kpi_resp.generation_source,
        "llm_isolation": kpi_resp.llm_isolation.model_dump(),
    }


@app.post("/api/v1/cds/cross-model-analysis")
def cds_cross_model_analysis(req: CDSCrossModelRequest):
    models = []
    for mid in req.model_ids:
        _, classified = _extract_and_classify_cds(mid)
        models.append(classified)
    relationships = cds_cross_analyzer.analyze(models)
    return {
        "model_ids": [m.model_id for m in models],
        "relationships": [r.model_dump() for r in relationships],
    }


@app.post("/api/v1/cds/validate-chart")
def cds_validate_custom_chart(req: CDSValidateChartRequest):
    _, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    ok, errors, item = cds_chart_recommender.validate_custom_chart(
        classified,
        chart_type=req.chart_type,
        measure=req.measure,
        dimensions=req.dimensions,
        title=req.title,
        secondary_measure=req.secondary_measure,
        aggregation=req.aggregation,
    )
    return {
        "is_valid": ok,
        "errors": errors,
        "chart": item.model_dump(),
    }


@app.post("/api/v1/cds/generate-dashboards")
def cds_generate_multi_dashboards(req: CDSGenerateDashboardsRequest):
    if not req.dashboards:
        raise HTTPException(status_code=422, detail="At least one dashboard configuration is required.")

    models_by_id = {}
    for d in req.dashboards:
        for w in d.get("widgets", []):
            sid = w.get("source_model_id")
            if sid and sid not in models_by_id:
                _, classified = _extract_and_classify_cds(sid)
                models_by_id[sid] = classified

    try:
        dash_configs = [UserDashboardConfig(**d) for d in req.dashboards]
        rels = [CrossModelRelationship(**r) for r in req.accepted_relationships]
        generated = cds_multi_dash_gen.generate_dashboards(dash_configs, models_by_id, rels)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Multi-dashboard generation failed: {exc}")

    return {
        "dashboard_count": len(generated),
        "dashboards": generated,
    }


cds_llm_designer = LLMDashboardDesigner()


@app.post("/api/v1/cds/llm-design-dashboard")
async def cds_llm_design_dashboard(req: CDSLLMDesignRequest):
    if not req.model_ids:
        raise HTTPException(status_code=422, detail="At least one CDS model_id is required.")

    models = []
    understandings = {}
    for mid in req.model_ids:
        _, classified = _extract_and_classify_cds(mid)
        models.append(classified)
        rows = req.actual_records_by_model.get(mid)
        if not rows:
            rows, _, _ = cds_preview_service.retrieve_actual_records(classified, limit=20, seed=42)
        understandings[mid] = cds_understanding_engine.analyze(classified, rows, lineage_scope="actual_only")

    blueprint = await asyncio.to_thread(
        cds_llm_designer.design,
        models,
        understandings,
        req.custom_kpis,
        req.user_prompt,
    )
    return blueprint.model_dump()


# ==============================================================================
# SAP S/4HANA CDS CONSUMPTION VIEW WORKFLOW ENDPOINTS
# ==============================================================================

cds_adapter = CDSConsumptionViewAdapter()
cds_extractor = CDSMetadataExtractionService(adapter=cds_adapter)
cds_preview_service = CDSDataPreviewService(adapter=cds_adapter)
cds_synth_generator = SyntheticBusinessDataGenerator()
cds_understanding_engine = CDSDataUnderstandingEngine()
cds_kpi_scorer = KPIRecommendationScorer()
cds_kpi_validator = KPIDefinitionValidator()
cds_custom_kpi_service = CustomKPIService()
sac_blueprint_generator = SACBlueprintGenerator()


def _extract_and_classify_cds(model_id: str, space_id: str | None = None):
    try:
        pkg = cds_extractor.extract_package(model_id=model_id, space_id=space_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"CDS metadata extraction failed: {exc}")
    classified = classify_model(pkg.metadata)
    return pkg, classified


@app.get("/api/v1/cds/status")
def cds_status():
    conn = cds_adapter.get_connection_status()
    return {
        **conn,
        "gemini_configured": bool(config.GEMINI_API_KEY),
        "default_privacy_policy": LlmDataSharingPolicy().model_dump(),
        "sac_registry_version": SAC_REGISTRY_VERSION,
    }


@app.get("/api/v1/cds/views")
def cds_list_views(search: str | None = None, business_area: str | None = None):
    try:
        views = cds_adapter.list_views(search=search, business_area=business_area)
        areas = sorted({v.business_area for v in cds_adapter.list_views()})
        return {
            "views": [v.model_dump() for v in views],
            "business_areas": areas,
            "connection_status": cds_adapter.get_connection_status(),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"CDS view discovery failed: {exc}")


@app.post("/api/v1/cds/extract-metadata")
def cds_extract_metadata(req: CDSViewRequest):
    pkg, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    return {
        "package": pkg.model_dump(),
        "classified_model": classified.model_dump(),
    }


@app.post("/api/v1/cds/extract-data")
def cds_extract_data(req: CDSDataExtractionRequest):
    pkg, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    policy = LlmDataSharingPolicy(**req.privacy_policy) if req.privacy_policy else LlmDataSharingPolicy()

    actual_rows, origin, is_live = cds_preview_service.retrieve_actual_records(
        classified, limit=req.actual_limit, seed=req.seed
    )
    privacy_report = cds_preview_service.apply_privacy_policy(actual_rows, classified, policy)
    synthetic_rows = cds_synth_generator.generate_from_actual(
        actual_rows, classified, count=req.synthetic_count, seed=req.seed
    )
    exploratory_rows = [*actual_rows, *synthetic_rows]

    lineage = DataLineageSummary(
        actual_count=len(actual_rows),
        synthetic_count=len(synthetic_rows),
        total_exploratory_count=len(exploratory_rows),
        data_origin=origin,
        is_live_sap=is_live,
        seed=req.seed,
        actual_disclaimer=(
            f"LIVE SAP S/4HANA DATA — {len(actual_rows)} actual records retrieved via OData."
            if is_live
            else f"LOCAL CDS REFERENCE ACTUALS — {len(actual_rows)} reference records for {classified.model_id} (S/4HANA credentials not configured; not live SAP production data)."
        ),
    )

    columns = [
        {
            "technical_name": f.technical_name,
            "label": f.label,
            "data_type": f.data_type,
            "role": f.role.value,
            "additivity": f.additivity.value if f.additivity else None,
            "dimension_category": f.dimension_category.value if f.dimension_category else None,
            "semantic_type": f.semantic_type,
            "unit": f.unit,
            "currency_field": f.currency_field,
            "unit_field": f.unit_field,
        }
        for f in classified.fields
        if not f.is_hidden
    ]

    return {
        "model_id": classified.model_id,
        "columns": columns,
        "actual_rows": actual_rows,
        "synthetic_rows": synthetic_rows,
        "exploratory_rows": exploratory_rows,
        "lineage": lineage.model_dump(),
        "privacy": privacy_report,
    }


@app.post("/api/v1/cds/understand")
def cds_understand_data(req: CDSUnderstandRequest):
    _, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    records = req.records
    if not records:
        records, _, _ = cds_preview_service.retrieve_actual_records(classified, limit=20, seed=42)
    report = cds_understanding_engine.analyze(classified, records, lineage_scope=req.lineage_scope)
    return report.model_dump()


@app.post("/api/v1/cds/recommend-kpis")
async def cds_recommend_kpis(req: CDSRecommendKpisRequest):
    _, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    actual_rows = req.actual_records
    if not actual_rows:
        actual_rows, _, _ = cds_preview_service.retrieve_actual_records(classified, limit=20, seed=req.seed)

    # Strictly metadata-only LLM recommendation + deterministic understanding & 100-pt scoring
    kpi_resp = await asyncio.to_thread(recommend_kpis, classified, 5, 6)
    understanding = cds_understanding_engine.analyze(classified, actual_rows, lineage_scope="actual_only")
    scored_kpis = cds_kpi_scorer.score_all(kpi_resp.kpis, classified, understanding, actual_rows)

    return {
        "model_id": classified.model_id,
        "scored_kpis": [s.model_dump() for s in scored_kpis],
        "understanding": understanding.model_dump(),
        "generation_source": kpi_resp.generation_source,
        "llm_isolation": kpi_resp.llm_isolation.model_dump(),
        "validation_report": kpi_resp.validation.model_dump(),
    }


@app.post("/api/v1/cds/validate-kpi")
def cds_validate_kpi(req: CDSValidateKpiRequest):
    _, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    actual_rows = req.actual_records
    if not actual_rows:
        actual_rows, _, _ = cds_preview_service.retrieve_actual_records(classified, limit=20, seed=42)
    try:
        kpi_in = CustomKpiInput(**req.kpi)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid KPI payload: {exc}")

    scored, validation = cds_custom_kpi_service.build_scored_custom_kpi(
        kpi_in,
        classified,
        actual_records=actual_rows,
        is_edited=req.is_edited,
        is_custom=req.is_custom,
    )
    return {
        "validation": validation.model_dump(),
        "scored_kpi": scored.model_dump(),
    }


@app.post("/api/v1/cds/generate-wireframe")
def cds_generate_wireframe(req: CDSWireframeRequest):
    _, classified = _extract_and_classify_cds(req.model_id, req.space_id)
    if not req.selected_kpis:
        raise HTTPException(status_code=422, detail="At least one KPI must be selected before generating a wireframe.")

    validated_kpis: List[KpiRecommendation] = []
    for item in req.selected_kpis:
        try:
            k_obj = KpiRecommendation(**item)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Invalid selected KPI '{item.get('kpi_name', '?')}': {exc}")
        # Validate each selected KPI deterministically
        chk = cds_kpi_validator.validate(
            CustomKpiInput(
                kpi_id=k_obj.kpi_id,
                kpi_name=k_obj.kpi_name,
                description=k_obj.business_explanation,
                primary_measure=k_obj.source_measure,
                secondary_measure=k_obj.source_measures[1] if len(k_obj.source_measures) > 1 else None,
                additional_measures=k_obj.source_measures[2:] if len(k_obj.source_measures) > 2 else [],
                aggregation=k_obj.aggregation,
                formula=k_obj.formula,
                dimensions=k_obj.suitable_dimensions,
                unit=k_obj.unit,
                currency_field=k_obj.currency_field,
            ),
            classified,
        )
        if not chk.is_valid:
            raise HTTPException(status_code=422, detail=f"KPI '{k_obj.kpi_name}' failed validation: {'; '.join(chk.errors)}")
        validated_kpis.append(k_obj)

    wireframe = build_demo_wireframe(classified, validated_kpis)
    blueprint = sac_blueprint_generator.generate(
        model=classified,
        kpis=validated_kpis,
        wireframe=wireframe,
        filters=wireframe.filters,
        kpi_metadata_extras=req.kpi_metadata_extras,
    )
    return {
        **wireframe.model_dump(),
        "blueprint": blueprint,
        "available_metadata": {
            "dimensions": {classified.model_id: [d.technical_name for d in classified.dimensions if not d.is_hidden]},
            "measures": {classified.model_id: [m.technical_name for m in classified.kpi_suitable_measures]},
        },
    }


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
