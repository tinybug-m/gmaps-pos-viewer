/**
 * Shown while a lead loads, shaped like the lead page so "Save & next" moves
 * straight into the next lead's layout instead of flashing the leads list.
 */
export default function Loading() {
  const block = "animate-pulse rounded-lg bg-white ring-1 ring-slate-200 motion-reduce:animate-none";
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6 lg:px-8" aria-busy="true">
      <span className="sr-only" role="status">
        Loading lead…
      </span>
      <div className="flex flex-col gap-4" aria-hidden>
        <div className="flex items-center justify-between">
          <div className="h-4 w-20 rounded bg-slate-200" />
          <div className="h-8 w-56 rounded-md bg-slate-200/70" />
        </div>
        <div className="flex flex-col gap-2">
          <div className="h-8 w-72 max-w-full animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
          <div className="h-4 w-80 max-w-full rounded bg-slate-100" />
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-6 xl:grid-cols-[minmax(0,1fr)_34rem]" aria-hidden>
        <div className={`${block} flex flex-col gap-4 p-5`}>
          <div className="h-4 w-16 rounded bg-slate-100" />
          <div className="h-6 w-48 rounded bg-slate-200" />
          <div className="h-[4.5rem] rounded-lg bg-emerald-700/15" />
          <div className="h-24 rounded-md bg-slate-50" />
          <div className="h-16 rounded-md bg-slate-50" />
        </div>
        <div className={`${block} flex flex-col gap-4 p-5`}>
          <div className="h-5 w-24 rounded bg-slate-200" />
          <div className="h-16 rounded-md bg-slate-50" />
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="h-14 rounded-md bg-slate-100" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
