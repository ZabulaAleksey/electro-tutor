import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { parseLessonContractEntry } from "./lesson-contract-file";
import {
  interactiveRegistry,
  resolveInteractiveComponent,
} from "./interactive-registry";
import {
  type LessonContractEntry,
  validateLessonContracts,
} from "./lesson-contract";

const lessonsDirectory = join(process.cwd(), "src", "content", "lessons");

function parseLesson(filePath: string): LessonContractEntry {
  const sourceName = relative(process.cwd(), filePath).replaceAll("\\", "/");
  const translationKey = relative(lessonsDirectory, filePath)
    .replaceAll("\\", "/")
    .replace(/^(ru|uk)\//, "")
    .replace(/\.mdx?$/, "");

  return parseLessonContractEntry(readFileSync(filePath, "utf8"), sourceName, translationKey);
}

function lessonFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return lessonFiles(path);
    }
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  });
}

function lesson(overrides: Partial<LessonContractEntry> = {}): LessonContractEntry {
  return {
    source: "src/content/lessons/ru/example.mdx",
    translationKey: "example",
    language: "ru",
    section: "dc",
    slug: "example",
    order: 1,
    duration: 10,
    draft: false,
    ...overrides,
  };
}

describe("lesson content contract", () => {
  it("keeps retired textbook files out of the lesson collection", () => {
    const entries = lessonFiles(lessonsDirectory).map(parseLesson);

    expect(entries).toEqual([]);
    expect(() => validateLessonContracts(entries)).not.toThrow();
  });

  it("rejects duplicate language/section/slug publication keys", () => {
    const duplicate = lesson({ source: "src/content/lessons/ru/duplicate.mdx" });

    expect(() => validateLessonContracts([lesson(), duplicate])).toThrow(
      /Duplicate publication key "ru\/dc\/example"/,
    );
  });

  it("rejects a published lesson without both published languages", () => {
    expect(() => validateLessonContracts([lesson()])).toThrow(
      /Published lesson "dc\/example" is missing a published uk version/,
    );
  });

  it("rejects a RU/UK pair stored under different filenames", () => {
    const ukLesson = lesson({
      source: "src/content/lessons/uk/different-name.mdx",
      translationKey: "different-name",
      language: "uk",
    });

    expect(() => validateLessonContracts([lesson(), ukLesson])).toThrow(
      /uses different translation filenames/,
    );
  });

  it("reports every cross-language metadata mismatch", () => {
    const ukLesson = lesson({
      source: "src/content/lessons/uk/example.mdx",
      language: "uk",
      section: "ac",
      slug: "other-example",
      order: 2,
      duration: 20,
      draft: true,
    });

    expect(() => validateLessonContracts([lesson(), ukLesson])).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(
          /inconsistent section:[\s\S]*inconsistent slug:[\s\S]*inconsistent order:[\s\S]*inconsistent duration:[\s\S]*inconsistent draft:/,
        ),
      }),
    );
  });

  it("uses YAML numeric syntax and the schema default for draft", () => {
    const source = `---
language: ru
section: dc
slug: example
order: 1e1
duration: 5e1
---
`;

    expect(parseLessonContractEntry(source, "example.mdx", "example")).toMatchObject({
      order: 10,
      duration: 50,
      draft: false,
    });
  });

  it("accepts lessons without an interactive key", () => {
    const source = `---
language: ru
section: dc
slug: example
order: 1
duration: 10
---
`;

    expect(parseLessonContractEntry(source, "example.mdx", "example").interactive).toBeUndefined();
    expect(resolveInteractiveComponent(undefined)).toBeUndefined();
  });

  it("accepts the known interactive on its registered lesson", () => {
    const source = `---
language: ru
section: dc
slug: mesh-current-method
order: 3
duration: 50
interactive: mesh-lesson
---
`;

    expect(parseLessonContractEntry(source, "mesh.mdx", "mesh").interactive).toBe(
      "mesh-lesson",
    );
    expect(interactiveRegistry["mesh-lesson"]).toMatchObject({
      section: "dc",
      slug: "mesh-current-method",
      component: expect.any(Function),
    });
    expect(resolveInteractiveComponent("mesh-lesson")).toBe(
      interactiveRegistry["mesh-lesson"].component,
    );
  });

  it("rejects an unknown interactive key", () => {
    const source = `---
language: ru
section: dc
slug: mesh-current-method
order: 3
duration: 50
interactive: arbitrary-module
---
`;

    expect(() => parseLessonContractEntry(source, "mesh.mdx", "mesh")).toThrow(
      /unknown interactive key "arbitrary-module"/,
    );
  });

  it("rejects a known interactive on an incompatible lesson", () => {
    const source = `---
language: ru
section: ac
slug: mesh-current-method
order: 3
duration: 50
interactive: mesh-lesson
---
`;

    expect(() => parseLessonContractEntry(source, "mesh.mdx", "mesh")).toThrow(
      /Interactive "mesh-lesson" is only allowed for dc\/mesh-current-method/,
    );
  });

  it("rejects a RU/UK pair with inconsistent interactive keys", () => {
    const ruLesson = lesson({
      source: "src/content/lessons/ru/mesh-current-method.mdx",
      translationKey: "mesh-current-method",
      slug: "mesh-current-method",
      interactive: "mesh-lesson",
    });
    const ukLesson = lesson({
      source: "src/content/lessons/uk/mesh-current-method.mdx",
      translationKey: "mesh-current-method",
      language: "uk",
      slug: "mesh-current-method",
    });

    expect(() => validateLessonContracts([ruLesson, ukLesson])).toThrow(
      /inconsistent interactive/,
    );
  });
});
