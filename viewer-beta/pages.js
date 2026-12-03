import { t } from "./i18n.js";

export const FIRST_PAGE = { id: "telas", name: "Screens" };

export const isBoard = (page) => page?.kind === "board";

export function homePage(pages) {
  return pages.find((page) => !isBoard(page)) ?? pages[0];
}

const SUBJECT_END = /\s+[·→|]\s+|:\s+/;

function fold(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function subjectTitle(name) {
  return String(name ?? "").split(SUBJECT_END)[0].trim();
}

export function subjectOf(name) {
  return fold(subjectTitle(name));
}

function pageOfSubject(pages, names, name) {
  const candidates = pages.filter((page) => !isBoard(page));
  if (candidates.length < 2) return null;
  const subject = subjectOf(name);
  const shared = candidates
    .map((page) => ({ page, count: page.sections.filter((id) => subjectOf(names.get(id)) === subject).length }))
    .filter((entry) => entry.count)
    .sort((a, b) => b.count - a.count)[0];
  if (shared) return shared.page;
  const folded = fold(name);
  return (
    candidates
      .filter((page) => folded === fold(page.name) || folded.startsWith(`${fold(page.name)} `))
      .sort((a, b) => b.name.length - a.name.length)[0] ?? null
  );
}

export function pagesOf(project) {
  const sectionIds = (project?.sections ?? []).map((section) => section.id);
  const known = new Set(sectionIds);
  const stored = Array.isArray(project?.pages) && project.pages.length ? project.pages : [{ ...FIRST_PAGE, sections: [] }];
  const taken = new Set();
  const pages = stored.map((page) => ({
    id: page.id,
    name: page.id === FIRST_PAGE.id && page.name === FIRST_PAGE.name ? t(FIRST_PAGE.name) : page.name,
    ...(isBoard(page) ? { kind: "board" } : {}),
    sections: isBoard(page) ? [] : (page.sections ?? []).filter((id) => known.has(id) && !taken.has(id) && taken.add(id)),
  }));
  const loose = sectionIds.filter((id) => !taken.has(id));
  const home = homePage(pages);
  const names = new Map((project?.sections ?? []).map((section) => [section.id, section.name ?? section.id]));
  const landing = loose.map((id) => [id, pageOfSubject(pages, names, names.get(id)) ?? home]);
  for (const [id, page] of landing) if (!isBoard(page)) page.sections = [...page.sections, id];
  return pages;
}

export function pageOfSection(pages, sectionId) {
  return pages.find((page) => page.sections.includes(sectionId)) ?? homePage(pages);
}

export function sectionsOnPage(pages, pageId) {
  const page = pages.find((entry) => entry.id === pageId) ?? pages[0];
  return { page, sections: new Set(page.sections), first: page === homePage(pages) && !isBoard(page) };
}

export function onPage(pages, pageId, sectionId) {
  const { sections, first } = sectionsOnPage(pages, pageId);
  return sectionId ? sections.has(sectionId) || (first && !pages.some((page) => page.sections.includes(sectionId))) : first;
}
