import Link from 'next/link';
import { ImportHub } from '@/components/import-hub';
import { Button } from '@/components/ui/button';
import { Sparkles, GitBranch, FileCode2, Presentation, ListChecks, Upload, Filter, Code2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

export default function HomePage() {
  return (
    <TooltipProvider>
      <main className="bg-noise relative isolate min-h-screen overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-sky-500/20 via-[#09090b] to-[#09090b]" />
        <div className="bg-grid pointer-events-none absolute inset-0 -z-10 opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_75%)]" />

        <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
          <div className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 text-white shadow-[0_0_24px_rgba(56,189,248,0.3)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight">Deconstruct.ai</span>
          </div>
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground sm:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#workflow" className="hover:text-foreground">Workflow</a>
            <a href="#stack" className="hover:text-foreground">Tech Stack</a>
          </nav>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="rounded-full border-white/15 bg-zinc-900/60 hover:border-sky-400/50 hover:bg-zinc-900"
              >
                <Link href="/workspace">Open Workspace</Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Jump back to your last analysis</TooltipContent>
          </Tooltip>
        </header>

        <section className="mx-auto max-w-4xl px-6 pt-16 text-center sm:pt-24">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-zinc-900/60 px-3 py-1 text-xs text-muted-foreground backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-sky-400" />
            AI-powered reverse engineering
          </span>
          <h1 className="mt-6 text-4xl font-bold tracking-tight sm:text-6xl">
            Understand any codebase{' '}
            <span className="bg-gradient-to-r from-sky-400 to-indigo-400 bg-clip-text text-transparent">
              visually, interactively, intelligently.
            </span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
            Upload a project ZIP or import a public GitHub repository — let Deconstruct.ai
            analyze, visualize, and explain the architecture with synchronized code, slides, and quizzes.
          </p>

          <div className="mx-auto mt-10 max-w-4xl">
            <ImportHub />
          </div>
        </section>

        <section id="features" className="mx-auto mt-24 grid max-w-6xl grid-cols-1 gap-4 px-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: FileCode2, title: 'Fast Ingestion', body: 'Drag-and-drop ZIP upload with smart filtering of build artifacts.' },
            { icon: GitBranch, title: 'AI Analysis', body: 'Gemini maps entry points, data flow, and module relationships.' },
            { icon: Presentation, title: 'Slides + Code', body: 'Interactive slides synchronized to Monaco editor line numbers.' },
            { icon: ListChecks, title: 'Smart Quizzes', body: 'Concept-reinforcement questions built from the source.' },
          ].map(({ icon: Icon, title, body }) => (
            <div key={title} className="group rounded-xl border border-white/10 bg-zinc-900/40 p-5 backdrop-blur-md transition-colors hover:border-sky-400/40 hover:bg-zinc-900/60">
              <Icon className="h-5 w-5 text-sky-400 transition-transform group-hover:scale-110" />
              <h3 className="mt-3 font-semibold tracking-tight">{title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{body}</p>
            </div>
          ))}
        </section>

        <section id="workflow" className="mx-auto mt-24 max-w-5xl px-6">
          <h2 className="text-2xl font-semibold tracking-tight">Project Workflow</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            From raw ZIP to a fully interactive learning session.
          </p>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { step: '01', icon: Upload, title: 'Upload ZIP', desc: 'Drop your repo archive; browser pre-filtering strips bloat before upload.' },
              { step: '02', icon: Filter, title: 'Parse & Prioritize', desc: 'Extracts entry points, routes, and core modules while skipping binaries.' },
              { step: '03', icon: Sparkles, title: 'Gemini Blueprint', desc: 'Maps architecture, execution flow, slides, and reinforcement quizzes.' },
              { step: '04', icon: Code2, title: 'Interactive Study', desc: 'Step through slides synced directly to Monaco Editor line numbers.' },
            ].map(({ step, icon: Icon, title, desc }) => (
              <div
                key={step}
                className="relative rounded-xl border border-white/10 bg-zinc-900/40 p-5 backdrop-blur-md transition-colors hover:border-indigo-400/40 hover:bg-zinc-900/60"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-medium text-indigo-400">{step}</span>
                  <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-sky-500/15 to-indigo-500/15 text-sky-400">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <h3 className="mt-3 font-semibold tracking-tight">{title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="stack" className="mx-auto mt-24 max-w-5xl px-6 pb-24">
          <h2 className="text-2xl font-semibold tracking-tight">Tech Stack</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 text-sm text-muted-foreground sm:grid-cols-3">
            {[
              'Next.js 15 (App Router)',
              'React 19',
              'Tailwind CSS',
              'shadcn/ui',
              'Monaco Editor',
              'Google Gemini API',
              'adm-zip',
              'TypeScript',
            ].map((s) => (
              <li key={s} className="rounded-md border border-white/10 bg-zinc-900/40 px-3 py-2 backdrop-blur-md">
                {s}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </TooltipProvider>
  );
}
