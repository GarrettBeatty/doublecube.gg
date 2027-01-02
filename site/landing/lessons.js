/** Shows on each lesson's card how much of it is done, and returns that for all of them (progress.ts in the game). */
function showProgress() {
  const stored = new Map((storage.get("board.lessons") ?? "").split(";").map((part) => part.split(":")).map(([id, isDone, step]) => [id, { isDone: isDone === "1", step: Number(step) }]));
  return [...document.querySelectorAll(".lessons a[data-steps]")].map((link) => {
    const { isDone, step } = stored.get(new URL(link.href).searchParams.get("lesson")) ?? { isDone: false, step: 0 };
    const part = isDone ? 1 : step > 0 ? Math.min(1, step / link.dataset.steps) : 0;
    link.querySelector(".progress i").style.width = `${100 * part}%`;
    link.querySelector(".state").textContent = isDone ? "Done" : part > 0 ? "Started" : "";
    return { link, isDone, part };
  });
}
