import React, { useEffect, useMemo, useState } from 'react';
import { Clock, SpellCheck, CheckCircle2, Sparkles, Loader2 } from 'lucide-react';
import {
  definePlugin,
  PLUGIN_API_VERSION,
  type PluginContext,
  type PluginFinding,
} from '@chronicle/plugin-api';
import { cn } from './lib/utils';
import { locateQuote } from './lib/proseMirrorText';
import { AiGrammar } from './lib/AiGrammarMarks';
import { aiGrammarPass } from './lib/aiGrammarService';

/**
 * Issues Panel — one navigable list of every finding in the chapter.
 *
 * It produces nothing itself. Checker plugins (Grammar Check, Tense Check)
 * publish to the host's findings bus and this subscribes, so the panel works
 * with whichever checkers happen to be installed — and shows an empty state
 * with a hint when none are.
 *
 * Also offers the on-demand AI grammar pass, which catches structural errors
 * (fragments, missing verbs) the rule engines can't, and paints them as purple
 * squiggles via its own decoration extension.
 */

interface Row {
  key: string;
  source: string;
  from: number | null;
  to: number | null;
  kind: string;
  message: string;
}

const SOURCE_LABEL: Record<string, string> = {
  grammar: 'Grammar',
  tense: 'Tense',
  ai: 'AI pass',
};

const IssuesPanel: React.FC<PluginContext> = (ctx) => {
  const { editor, services } = ctx;
  const [findings, setFindings] = useState<Record<string, PluginFinding[]>>(() => services.findings.snapshot());
  const [aiRows, setAiRows] = useState<PluginFinding[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Live subscription to whatever the installed checkers publish.
  useEffect(() => services.findings.subscribe(setFindings), [services]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const [source, list] of Object.entries(findings)) {
      list.forEach((f, i) => {
        out.push({
          key: `${source}:${i}:${f.start}`,
          source,
          from: f.start,
          to: f.end,
          kind: f.kind,
          message: f.message,
        });
      });
    }
    for (const [i, f] of aiRows.entries()) {
      out.push({ key: `ai:${i}`, source: 'ai', from: f.start, to: f.end, kind: f.kind, message: f.message });
    }
    return out.sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
  }, [findings, aiRows]);

  const jump = (from: number | null, to: number | null) => {
    if (from == null || to == null || !editor || editor.isDestroyed) return;
    editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
  };

  const runAiPass = async () => {
    if (!editor || editor.isDestroyed) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const issues = await aiGrammarPass(editor.state.doc.textContent);
      const located: PluginFinding[] = [];
      const marks: { from: number; to: number; message: string }[] = [];
      for (const issue of issues) {
        const loc = locateQuote(editor, issue.quote);
        if (!loc) continue;
        located.push({ start: loc.from, end: loc.to, kind: 'ai', message: issue.message });
        marks.push({ from: loc.from, to: loc.to, message: issue.message });
      }
      setAiRows(located);
      editor.commands.setAiMarks(marks);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI pass failed');
    } finally {
      setAiLoading(false);
    }
  };

  const hasCheckers = Object.keys(findings).length > 0;

  return (
    <div className="flex-1 overflow-y-auto pr-1 mt-2 space-y-2">
      {services.ai.available && (
        <button
          onClick={runAiPass}
          disabled={aiLoading}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] uppercase font-black tracking-widest bg-purple-500/10 text-purple-600 dark:text-purple-300 hover:bg-purple-500/20 transition-all disabled:opacity-50"
        >
          {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          Run AI grammar pass
        </button>
      )}
      {aiError && <p className="px-3 py-2 text-[10px] text-red-500 bg-red-500/10 rounded-xl">{aiError}</p>}

      {rows.length === 0 && (
        <div className="h-40 flex flex-col items-center justify-center text-center px-6">
          <CheckCircle2 className="w-6 h-6 opacity-20 mb-3" />
          <p className="text-[10px] uppercase tracking-widest font-bold opacity-30">
            {hasCheckers ? 'No issues found' : 'No checkers enabled'}
          </p>
          {!hasCheckers && (
            <p className="text-[10px] opacity-30 mt-2 leading-relaxed">
              Enable the Grammar Check or Tense Check plugin in Settings and their findings appear here.
            </p>
          )}
        </div>
      )}

      {rows.map((r) => (
        <button
          key={r.key}
          onClick={() => jump(r.from, r.to)}
          className="w-full text-left px-3 py-2.5 rounded-xl border border-black/5 dark:border-white/5 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
        >
          <div className="flex items-center gap-2 mb-0.5">
            <span
              className={cn(
                'px-1.5 py-0.5 rounded text-[8px] uppercase font-black tracking-widest',
                r.source === 'tense' && 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
                r.source === 'grammar' && 'bg-red-500/15 text-red-500',
                r.source === 'ai' && 'bg-purple-500/15 text-purple-500',
              )}
            >
              {SOURCE_LABEL[r.source] ?? r.source}
            </span>
            <span className="text-[9px] font-mono opacity-30">{r.kind}</span>
          </div>
          <p className="text-[11px] leading-relaxed opacity-70">{r.message}</p>
        </button>
      ))}
    </div>
  );
};

export default definePlugin({
  apiVersion: PLUGIN_API_VERSION,
  id: 'chronicle.issuespanel',
  name: 'Issues Panel',
  description: 'A navigable list of every checker finding, with an on-demand AI grammar pass.',

  contributes: {
    // Its own decoration layer for the AI pass — independent of the live
    // squiggles the checker plugins paint.
    editorExtensions: () => [AiGrammar],
    sidebarTabs: [
      {
        id: 'issues',
        label: 'Issues',
        icon: SpellCheck,
        render: (ctx) => <IssuesPanel {...ctx} />,
      },
    ],
  },
});
