import { ShieldCheck } from 'lucide-react';

const DashboardFooter = ({ pageNum = 1, totalPages = 10, rowCount = 0, llmRowsSent = 0, generationSource = 'metadata_fallback' }) => {
  return (
    <footer className="sac-footer">
      <div className="sac-footer-left">
        <span className="sac-sim-dot" />
        <span>Simulated sample data ({rowCount} rows filtered)</span>
        <span className="sac-footer-sep">•</span>
        <span className="sac-footer-iso">
          <ShieldCheck size={12} /> {llmRowsSent} data rows sent to LLM
        </span>
        <span className="sac-footer-sep">•</span>
        <span>KPI Engine: {generationSource === 'gemini' ? 'Gemini Metadata Analysis' : 'Metadata-Driven Fallback'}</span>
      </div>
      <div className="sac-footer-right">
        YASH Technologies | {pageNum} / {totalPages}
      </div>
    </footer>
  );
};

export default DashboardFooter;
