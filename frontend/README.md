# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Collection centre data

The recipient dashboard reads real centre records from
`${VITE_API_BASE_URL}/collection-centres`. Set `VITE_API_BASE_URL` to the
backend origin in the frontend environment. The endpoint must return a JSON
array with `id`, `name`, `address`, `latitude`, `longitude`, `blanketQuantity`,
and `jacketQuantity` for each centre. Invalid or duplicate records are treated
as service errors rather than displayed.

When `VITE_API_BASE_URL` is unset, the frontend makes no request and displays an
empty state; it does not substitute sample centre data. The current centre
service is read-only. Centre management and cross-user delivery-claim
concurrency require authenticated backend write endpoints and conditional
writes. The dashboard role selector is a frontend view selector, not an
authorization boundary.
