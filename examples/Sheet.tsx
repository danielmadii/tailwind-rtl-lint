import { cn } from "./utils";

export function Sheet({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <aside className="fixed inset-y-0 right-0 w-80 border-l bg-white p-6">
      <button className="absolute top-4 right-4" aria-label="Close">✕</button>
      <h2 className="pr-8 text-left text-lg font-semibold">{title}</h2>
      <nav className="mt-4 flex space-x-2">{children}</nav>
      <span className={cn("ml-auto rounded-l-full", "rtl:mr-2")} />
    </aside>
  );
}
