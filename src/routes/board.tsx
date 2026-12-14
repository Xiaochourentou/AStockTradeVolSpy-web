import { createFileRoute } from "@tanstack/react-router";
import { BoardView } from "@/components/dashboard/BoardView";

export const Route = createFileRoute("/board")({
  component: BoardPage,
});

function BoardPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6 xl:px-8">
      <BoardView />
    </main>
  );
}
