---
name: "react"
description: >-
  Master router for React and Next.js development, components, hooks, performance, state management,
  UI patterns, React Flow, TypeScript, and modernization. Read focused internal guides for the
  relevant task. Subjects include design, implementation, review, debugging, modernizing React
  applications, components, and hooks. Additionally, use for React and TSX composition, effects, state
  management, forms, accessibility, async UI, testing, profiling and performance, SSR and hydration,
  Next.js App Router and Server Components, Vite setup and production builds, React upgrades, and
  typed React Flow diagrams, React Native and Expo architecture, native navigation, animations, lists,
  and mobile performance.
---

# React: Master Skill Router

One discoverable skill with focused, internal references. Select the smallest relevant guide set rather than reading everything.

## Routing index

### Component architecture and hooks

| User intent | Read this guide |
| --- | --- |
| React component architecture and hooks | [guides/react-patterns/GUIDE.md](guides/react-patterns/GUIDE.md) |

### UI patterns and asynchronous interfaces

| User intent | Read this guide |
| --- | --- |
| Loading, errors, accessibility and UI states | [guides/react-ui-patterns/GUIDE.md](guides/react-ui-patterns/GUIDE.md) |

### State management

| User intent | Read this guide |
| --- | --- |
| State management, query caching and choosing stores | [guides/react-state-management/GUIDE.md](guides/react-state-management/GUIDE.md) |

### Performance and optimization

| User intent | Read this guide |
| --- | --- |
| React and Next.js performance | [guides/react-best-practices/GUIDE.md](guides/react-best-practices/GUIDE.md) |
| Diagnosing an individual slow component | [guides/react-component-performance/GUIDE.md](guides/react-component-performance/GUIDE.md) |

### Next.js development

| User intent | Read this guide |
| --- | --- |
| Next.js App Router and development workflow | [guides/react-nextjs-development/GUIDE.md](guides/react-nextjs-development/GUIDE.md) |

### React modernization

| User intent | Read this guide |
| --- | --- |
| React version upgrades, class-to-hooks migration | [guides/react-modernization/GUIDE.md](guides/react-modernization/GUIDE.md) |

### React Flow and typed nodes

| User intent | Read this guide |
| --- | --- |
| React Flow canvas, graphs, hierarchical navigation | [guides/react-flow-architect/GUIDE.md](guides/react-flow-architect/GUIDE.md) |
| Typed custom React Flow nodes | [guides/react-flow-node-ts/GUIDE.md](guides/react-flow-node-ts/GUIDE.md) |

### React Native and Expo

| User intent | Read this guide |
| --- | --- |
| Native architecture, navigation, offline workflows and Expo | [guides/react-native-architecture/GUIDE.md](guides/react-native-architecture/GUIDE.md) |
| Native performance, animation, lists, UI and platform rules | [guides/react-native-skills/GUIDE.md](guides/react-native-skills/GUIDE.md) |

## Workflow

1. Identify whether the task concerns React, Next.js, React Flow, React Native/Expo, or multiple layers.
2. Load the matching guide from the routing index. For ambiguous tasks, start with `react-patterns`; add one focused companion guide when useful.
3. Follow the selected guide's actual examples and safeguards; open adjacent references and rule files only as needed.
4. Treat version-specific guidance as potentially dated: check the project's installed versions and official documentation for version-sensitive APIs and behavior.
5. Validate TypeScript, tests, lint, and builds using the project's existing commands where available; do not claim to have run checks without executing them.

## Cross-guide choices

- UI components: start with `react-patterns`, then `react-ui-patterns`.
- Next.js performance: start with `react-best-practices`, then `react-nextjs-development`.
- React Flow application: start with `react-flow-architect`, then `react-flow-node-ts` for node implementation.
- Component performance: `react-component-performance` for diagnosis, `react-best-practices` for broader optimization.
- State management: `react-state-management`; avoid adding a store when local state suffices.

- React Native and Expo: start with `react-native-architecture` for architecture and `react-native-skills` for targeted platform rules. Do not assume browser APIs apply to native.

## Internal assets

Additional `rules/`, `references/`, `resources/`, `agents/`, and `AGENTS.md` content resides alongside each guide. These are reference material, not separately installable skills.


## References

| Task | Reference |
| --- | --- |
| Components, hooks, identity, typed props, accessibility, and testing | [Components and hooks](references/components-and-hooks.md) |
| State ownership, Redux Toolkit, Zustand, Jotai, TanStack Query, forms, and async UI | [State and async UI](references/state-and-async-ui.md) |
| Profiler, render isolation, waterfalls, bundles, and long lists | [Performance](references/performance.md) |
| React + Vite setup, project structure, aliases, HMR, env, testing, assets, and builds | [Vite](references/vite.md) |
| Next.js routing, Server Components, hydration, caching, and mutations | [Next.js and server rendering](references/nextjs-and-server-rendering.md) |
| Class-to-hooks migrations, version upgrades, codemods, and React 19 adoption | [Modernization](references/modernization.md) |
| Typed React Flow nodes, graph state, layout, navigation, and profiling | [React Flow](references/react-flow.md) |

Use the repository's pinned dependencies. Verify version-sensitive APIs against official documentation before adopting them. For general TypeScript type design, use TypeScript Master when available.
