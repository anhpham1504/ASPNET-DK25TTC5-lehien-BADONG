# Tests

`BaDong.CoastalEscape.Tests` is the automated test project for repository data integrity and `ContentService` behavior. It targets `net10.0`, references the production project, and uses xUnit.net v3 with Microsoft Testing Platform.

Run it from the repository root:

```powershell
dotnet restore tests/BaDong.CoastalEscape.Tests/BaDong.CoastalEscape.Tests.csproj
dotnet test --project tests/BaDong.CoastalEscape.Tests/BaDong.CoastalEscape.Tests.csproj -c Release --no-restore
```

The copied test inputs come directly from `src/BaDong.CoastalEscape/wwwroot/data` and `wwwroot/images` at build time. The detailed automated coverage and the separate manual browser matrix are maintained in [`docs/TEST_PLAN.md`](../docs/TEST_PLAN.md).

## Browser regression tests

Run from the repository root with Node.js 24 or later, .NET 10 and the `wasm-tools` workload:

```powershell
npm ci --prefix tests --ignore-scripts
npm exec --prefix tests --no -- playwright install chromium
dotnet publish src/BaDong.CoastalEscape/BaDong.CoastalEscape.csproj -c Release -o publish -p:WasmBuildNative=true -p:RunAOTCompilation=false
node tests/browser-regressions.cjs publish/wwwroot artifacts/browser-regressions
```

The runner serves the Release files on loopback. It simulates the GitHub Pages repository path and its 404 redirect, and runs Chromium with its sandbox enabled. Failed cases save screenshots and Playwright traces. CI uses the same runner and passes the artifact from the Linux Release publish to the Windows browser job.

Set `BA_DONG_VISUAL_QA=1` to save screenshots and computed layout measurements across the viewport matrix.
