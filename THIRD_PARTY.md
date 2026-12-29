# Third-party software

The [Apache-2.0 license](LICENSE) covers anysale's original source. External software keeps its own terms. See [NOTICE](NOTICE) and [the lockfile](package-lock.json) for attribution and resolved versions.

| Component | Purpose | Upstream |
| --- | --- | --- |
| Svelte, Vite, Tailwind CSS and daisyUI | Client and styling | [Svelte](https://github.com/sveltejs/svelte), [Vite](https://github.com/vitejs/vite), [Tailwind](https://github.com/tailwindlabs/tailwindcss), [daisyUI](https://github.com/saadeghi/daisyui) |
| Apache ECharts and ZRender | Charts and canvas rendering | [ECharts](https://github.com/apache/echarts), [ZRender](https://github.com/ecomfe/zrender) |
| Manrope and Lucide | Locally served font and UI icons | [Manrope](https://github.com/googlefonts/manrope), [Lucide](https://github.com/lucide-icons/lucide) |
| Payload, Express and PostgreSQL | Application, storage and jobs | [Payload](https://github.com/payloadcms/payload), [Express](https://github.com/expressjs/express), [PostgreSQL](https://www.postgresql.org/about/licence/) |
| Playwright, Nodemailer, mailparser and Sharp | Browser, email and image handling | [Playwright](https://github.com/microsoft/playwright), [Nodemailer](https://github.com/nodemailer/nodemailer), [mailparser](https://github.com/nodemailer/mailparser), [Sharp](https://github.com/lovell/sharp) |

The web build emits `dist/dependencies.txt` containing bundler-generated licenses and additional notices for styles, fonts, icons and charts. Keep it with redistributed web builds. Check all relevant licenses separately if you redistribute server dependencies, native libraries, fonts, browser binaries or container images.

The dashboard screenshot uses the project's fictional demo. No live mailbox, private item images or deployment files are required. Gmail, Composio, OpenAI and Dify are independent integrations with their own terms.
