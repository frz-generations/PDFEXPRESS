#!/usr/bin/env python3
# FRZ PDF Express — static security and integrity checks
# Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations
# SPDX-License-Identifier: MIT
"""Run dependency-free repository checks: python3 tools/check-project.py"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
ERRORS: list[str] = []


def check(condition: bool, message: str) -> None:
    if not condition:
        ERRORS.append(message)


class MarkupInventory(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.scripts: list[str] = []
        self.links: list[str] = []
        self.csp: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if tag == "script" and values.get("src"):
            self.scripts.append(values["src"] or "")
        if tag in {"link", "img", "iframe", "source", "audio", "video"}:
            value = values.get("href") if tag == "link" else values.get("src")
            if value:
                self.links.append(value)
        if tag == "meta" and (values.get("http-equiv") or "").lower() == "content-security-policy":
            self.csp = values.get("content") or ""


def main() -> int:
    landing = (ROOT / "index.html").read_text(encoding="utf-8")
    app_source = (ROOT / "app.html").read_text(encoding="utf-8")
    catalog_ids: dict[str, list[str]] = {}
    for page_name, source in (("index.html", landing), ("app.html", app_source)):
        catalog_match = re.search(r"const\s+TOOLS\s*=\s*\[(.*?)^\s*\];", source, flags=re.DOTALL | re.MULTILINE)
        check(catalog_match is not None, f"{page_name}: missing tool catalog")
        ids = re.findall(r"\{\s*id:\s*'([^']+)'", catalog_match.group(1) if catalog_match else "")
        catalog_ids[page_name] = ids
        check(len(ids) == 33, f"{page_name}: expected 33 catalog tools, found {len(ids)}")
        check(len(ids) == len(set(ids)), f"{page_name}: tool catalog contains duplicate IDs")
    check(catalog_ids["index.html"] == catalog_ids["app.html"], "Landing and app tool catalogs differ in IDs or order")
    policy_source = (ROOT / "policies.html").read_text(encoding="utf-8").lower()
    check("local recent-files history" in landing.lower() and "local recent-files history" in app_source.lower(), "Landing and app must disclose local Viewer history")
    check("indexeddb" in policy_source and "clear history" in policy_source, "Privacy page must disclose IndexedDB and history deletion")
    check("nothing you open here is ever saved anywhere" not in app_source.lower(), "App retains an inaccurate zero-retention claim")
    check("keeps slide layout, shapes, pictures and tables" not in app_source.lower(), "App retains an unsupported PPTX fidelity claim")
    check("keeps formatting, tables, pictures, headers and footers" not in app_source.lower(), "App retains an unsupported DOCX fidelity claim")

    package_config = json.loads((ROOT / "desktop" / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "desktop" / "package-lock.json").read_text(encoding="utf-8"))
    print_source = (ROOT / "print.js").read_text(encoding="utf-8")
    print_helpers = (ROOT / "desktop" / "print-capabilities.js").read_text(encoding="utf-8")
    winprint_source = (ROOT / "desktop" / "winprint.js").read_text(encoding="utf-8")
    cups_helper = (ROOT / "desktop" / "cups-ipp.js").read_text(encoding="utf-8")
    merge_helper = (ROOT / "merge.js").read_text(encoding="utf-8")
    desktop_main = (ROOT / "desktop" / "main.js").read_text(encoding="utf-8")
    service_worker = (ROOT / "sw.js").read_text(encoding="utf-8")
    check(package_config.get("version") == "1.1.0", "Desktop package version is inconsistent with supplied source version 1.1.0")
    check("print-capabilities.js" in package_config.get("build", {}).get("files", []), "Electron package must include platform print capability helpers")
    check("cups-ipp.js" in package_config.get("build", {}).get("files", []), "Electron package must include the CUPS IPP capability helper")
    check("cups-client" in package_config.get("build", {}).get("deb", {}).get("depends", []), "Debian package must declare the CUPS client utilities used for direct printing")
    check(all(f'id="{control}"' in print_source for control in ("prPaper", "prMType", "prQual", "prSystemPrint")), "Print workflow must retain paper, media, quality and native system-dialog controls")
    check('id="prTray"' not in print_source and 'id="pyTray"' not in print_source, "FRZ print window and its custom properties window must not expose a tray selector")
    check("No tray choices reported" not in print_source and "Automatic (reported by printer)" not in print_source, "Print UI must not retain tray-selector placeholder copy")
    check("PageMediaSize" in print_helpers and "media=" in print_helpers, "Printer helper must map Windows media size and standard CUPS media options")
    check(all(name in cups_helper for name in ("media-type-supported", "media-col-database", "printer-resolution-supported", "print-quality-supported")), "CUPS helper must query the standard non-tray IPP capability attributes")
    check("queryLocalPrinter(name)" in desktop_main and "mergeCapabilities(base, ipp)" in desktop_main, "Desktop printer discovery must supplement lpoptions with local CUPS IPP data")
    check(all(name not in print_helpers for name in ("InputBin", "InputSlot", "media-source")), "Shared printer helpers must not map or send tray/input-bin options")
    check("$q.DefaultPrintTicket" in winprint_source, "Windows direct printing must start from the queue default PrintTicket")
    check("$q.GetPrintCapabilitiesAsXml()" in winprint_source and "$ticketDoc.ImportNode($sourceOption, $true)" in winprint_source and "Copy-ReferencedNamespaces $sourceFeature $ticketRoot $capNs" in winprint_source and "Copy-ReferencedNamespaces $sourceOption $ticketRoot $capNs $true" in winprint_source and "Copy-InScopeNamespaces $capsDoc.DocumentElement" not in winprint_source and "GetNamespaceOfPrefix($prefix)" in winprint_source and "GetNamespaceOfPrefix('')" in winprint_source and "Add-QNameNamespace $node $target ([string]$a.Value)" in winprint_source and "if ($a.LocalName -eq 'constrained') { Add-QNameNamespace" in winprint_source and "http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords') { $uri = 'https://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'" in winprint_source and "ancestor-or-self::psf:Property" in winprint_source and "IsWellFormedUriString($uri, [System.UriKind]::Absolute)" in winprint_source and "CreateAttribute('xmlns', $prefix, $xmlnsNs)" in winprint_source and "SelectNodes('.//psf:Property', $ticketNs)" in winprint_source and "$property.ParentNode.RemoveChild($property)" in winprint_source, "Windows PrintTicket must declare only referenced valid driver QNames under the standard keyword URI and strip every capability-only Property descendant")
    check("fallbackRequired = $true; stage = 'pre-submit'" in winprint_source and "$delta = $null" in winprint_source and "$pt.GetXmlStream()" in winprint_source and "diagnosticPath = $ticketDiagnosticPath" in winprint_source and "wr.diagnosticPath" in print_source and "$dlg.ShowDialog()" not in winprint_source and "wr.fallbackRequired === true && wr.stage === 'pre-submit'" in print_source and "continueFallback = window.confirm" in print_source and "if (!continueFallback)" in print_source and "doSystemPrint(part)" in print_source and "if (!confirmed)" in print_source, "Windows printing must preserve the rejected delta for diagnosis, distinguish safe pre-submit errors from ambiguous failures and retain duplicate/manual-duplex safeguards")
    check('<script src="merge.js"></script>' in app_source and "window.frzMergePdfDocuments(PDFDocument, orderedFiles" in app_source, "Merge UI must use the validated local merge helper")
    check("useObjectStreams: false" in merge_helper and "output.copyPages(normalized, indices)" in merge_helper and "Could not import “" in merge_helper, "Merge helper must recover page-import failures and report source-file errors")
    check("typeof recovery.confirmRasterize" in merge_helper and "if (accepted)" in merge_helper and "No image conversion was performed." in merge_helper, "Merge helper must never rasterize a failing PDF without explicit consent")
    check("rasterizePdfAsPages" in app_source and "Continue with page images?" in app_source and "selectable text, links and form interactivity will not be preserved" in app_source, "Merge UI must disclose page-image fallback effects before asking for consent")
    check("No paper types reported" in print_source, "Print UI must explain empty media capability lists rather than showing misleading default-only selectors")
    check("mediaTypeKey: drv.mediaTypeKey" in print_source and "qualityKey: drv.qualityKey" in print_source, "Print UI must preserve selected queue-reported media and quality keys")
    check("media-source-supported" not in cups_helper and "media-source=" not in print_helpers, "CUPS discovery and direct jobs must not request or set an input source")
    check("Math.min(1200" in print_source, "Print quality selector must not silently cap the advertised 1200-DPI setting")
    check("frz-pdf-express-v42" in service_worker and "'./print.js'" in service_worker and "'./print-color.js'" in service_worker and "'./merge.js'" in service_worker and "'./pwa-launch.js'" in service_worker and "'./pdf-page-zoom.js'" in service_worker, "Changed PDF/view workflows, including the phone page-zoom helper, must be precached under an incremented service-worker cache version")
    check("window.frzDownloadFile = function(bytes, filename, mime)" in app_source and "if (appleMobile && !window.frzDesktop){ queueIOSDownload(blob, name); return { queued: true, filename: name }; }" in app_source and "link.download = filename" in app_source, "iOS downloads must use a visible, user-tapped named file link instead of relying on a delayed synthetic click")
    download_modules = ("converters.js", "advanced-tools.js", "scan-phone.js", "print.js", "viewer.js")
    check(all("window.frzDownloadFile" in (ROOT / name).read_text(encoding="utf-8") for name in download_modules), "All converter, advanced-tool, scan, print-to-file and viewer exports must use the shared download service")
    check('<script src="print-color.js"></script>' in app_source and "resolveGrayscale(g('prGray').checked, dlg._pp.letPrinter)" in print_source and "grayscalePixels(a)" in print_source, "The print color helper must load before the UI and prepare neutral page pixels independently of direct-print routing")
    check((ROOT / "desktop" / "test" / "print-color.test.js").is_file(), "Print grayscale pixel and direct-print policy regression tests are required")
    check("<script src=\"pdf-render.js\"></script>" in app_source and "'./pdf-render.js'" in service_worker and "renderPdfPagesProgressively" in app_source, "PDF page previews must use the local progressive renderer in online and offline app shells")
    page_zoom = (ROOT / "pdf-page-zoom.js").read_text(encoding="utf-8")
    check('<script src="pdf-page-zoom.js"></script>' in app_source and "addEventListener('touchstart'" in page_zoom and "addEventListener('touchmove'" in page_zoom and "Fit page to preview width" in page_zoom and "Pinch with two fingers to zoom" in page_zoom and "wrap.style.transform = `scale(${scale})`" in page_zoom and "wrap.dataset.frzZoomScale = String(scale)" in page_zoom, "Markup and form-fill page previews must fit their slots and scale each page and overlay together with accessible touch zoom controls")
    check(app_source.count("slot.className = 'page-slot'") == 2 and "function rectToPoints(a, pageData)" in app_source and "Number(pageData.wrap.dataset.frzZoomScale) || 1" in app_source and "a.x / RENDER_SCALE" in app_source and "field.x / RENDER_SCALE" in app_source, "Responsive annotation and form-fill previews must preserve intrinsic PDF page coordinates during zoom")
    check('id="organizeViewPages"' in app_source and 'id="organizeReader"' in app_source and 'organize-reader-delete' in app_source, "Delete Pages must provide a reader-style view and per-page delete action")
    viewer_source = (ROOT / "viewer.js").read_text(encoding="utf-8")
    launch_source = (ROOT / "pwa-launch.js").read_text(encoding="utf-8")
    check('<script src="pwa-launch.js"></script>' in app_source and "FRZProcessPdfLaunch(launchParams" in app_source and "FRZOpenPdfInViewer(files)" in app_source, "PWA file launches must pass all received documents to the existing viewer")
    check("await handle.getFile()" in launch_source and "await openPdfs(files)" in launch_source, "PWA file launch helper must collect each usable file before opening the viewer")
    check("addEventListener('pointerdown'" in viewer_source and "addEventListener('pointermove'" in viewer_source and "addEventListener('pointercancel'" in viewer_source, "Viewer area selection must handle touch-capable pointer events and cancel cleanup")
    check("overflow-x:auto" in viewer_source and "min-width:44px;min-height:44px" in viewer_source and "@media (pointer:coarse)" in viewer_source, "Phone viewer must retain a scrollable tool strip and visible large touch controls")
    check("window.addEventListener('focus', verifyDefault)" in viewer_source and "document.addEventListener('visibilitychange', onVisibility)" in viewer_source, "Desktop default-viewer prompt must recheck the system setting on return from OS settings")
    lock_root = lock.get("packages", {}).get("", {})
    check(lock.get("lockfileVersion") == 3, "Expected npm lockfile version 3")
    check(lock_root.get("devDependencies") == package_config.get("devDependencies"), "Lockfile root dependencies do not match desktop/package.json")

    sbom = json.loads((ROOT / "SBOM.spdx.json").read_text(encoding="utf-8"))
    check(sbom.get("spdxVersion") == "SPDX-2.3", "SBOM must use SPDX 2.3")
    sbom_packages = sbom.get("packages", [])
    npm_package_count = sum(1 for package in lock.get("packages", {}) if package.startswith("node_modules/"))
    recorded_npm_count = sum(1 for package in sbom_packages if str(package.get("downloadLocation", "")).startswith("https://registry.npmjs.org/"))
    check(recorded_npm_count == npm_package_count, f"SBOM npm package count differs from lockfile ({recorded_npm_count} vs {npm_package_count})")
    package_names_versions = {(package.get("name"), package.get("versionInfo")) for package in sbom_packages}
    for name, version in package_config.get("devDependencies", {}).items():
        check((name, version) in package_names_versions, f"SBOM missing direct dependency {name}@{version}")
    sbom_files = {item.get("fileName"): item for item in sbom.get("files", [])}
    expected_vendor_files = {p.relative_to(ROOT).as_posix() for p in (ROOT / "vendor").rglob("*") if p.is_file() and p.name != "README.md"}
    recorded_vendor_files = {name.removeprefix("./") for name in sbom_files if isinstance(name, str) and name.startswith("./vendor/")}
    check(recorded_vendor_files == expected_vendor_files, "SBOM vendor file list differs from the supplied vendor snapshot")
    for relative in sorted(expected_vendor_files):
        item = sbom_files.get(f"./{relative}", {})
        checksums = item.get("checksums", [])
        expected_hash = hashlib.sha256((ROOT / relative).read_bytes()).hexdigest()
        check(any(c.get("algorithm") == "SHA256" and c.get("checksumValue") == expected_hash for c in checksums), f"SBOM SHA-256 does not match {relative}")
    sbom_ids = [sbom.get("SPDXID"), *(item.get("SPDXID") for item in sbom_packages), *(item.get("SPDXID") for item in sbom.get("files", []))]
    check(len(sbom_ids) == len(set(sbom_ids)), "SBOM has duplicate SPDX identifiers")
    known_ids = set(sbom_ids)
    for relation in sbom.get("relationships", []):
        check(relation.get("spdxElementId") in known_ids, "SBOM relationship uses an unknown source SPDX identifier")
        check(relation.get("relatedSpdxElement") in known_ids, "SBOM relationship uses an unknown target SPDX identifier")

    for name in ("index.html", "app.html", "policies.html"):
        parser = MarkupInventory()
        source = (ROOT / name).read_text(encoding="utf-8")
        parser.feed(source)
        parser.close()
        check(parser.csp is not None, f"{name}: missing meta Content-Security-Policy")
        if parser.csp is not None:
            csp = parser.csp
            check("default-src 'self'" in csp, f"{name}: CSP does not default to same-origin")
            check("object-src 'none'" in csp, f"{name}: CSP must block plugin/object content")
            check("base-uri 'self'" in csp, f"{name}: CSP must restrict base-uri")
            check("form-action 'self'" in csp, f"{name}: CSP must restrict form-action")
            check("'unsafe-eval'" not in csp, f"{name}: CSP must not enable unsafe-eval")
            connect = re.search(r"(?:^|;\s*)connect-src\s+([^;]+)", csp)
            if connect:
                tokens = connect.group(1).split()
                check(not any(token.startswith("https:") or token.startswith("http:") or token == "*" for token in tokens),
                      f"{name}: connect-src allows a remote origin")
        for src in parser.scripts:
            parsed = urlparse(src)
            check(not parsed.scheme and not src.startswith("//"), f"{name}: non-local script source {src}")
        for src in parser.links:
            parsed = urlparse(src)
            check(not parsed.scheme and not src.startswith("//"), f"{name}: non-local asset reference {src}")

    main_process = (ROOT / "desktop" / "main.js").read_text(encoding="utf-8")
    ipc_handlers = list(re.finditer(r"ipcMain\.handle\(", main_process))
    check(len(ipc_handlers) == 9, f"Expected 9 existing desktop IPC channels, found {len(ipc_handlers)}")
    for index, match in enumerate(ipc_handlers):
        end = ipc_handlers[index + 1].start() if index + 1 < len(ipc_handlers) else len(main_process)
        handler = main_process[match.start():end]
        channel = re.search(r"ipcMain\.handle\(\s*['\"]([^'\"]+)", handler)
        channel_name = channel.group(1) if channel else f"handler #{index + 1}"
        check("fromMain(e)" in handler, f"Desktop IPC channel {channel_name} lacks trusted main-frame validation")

    for target in ("desktop/security.js", "desktop/test/security.test.js", "desktop/print-capabilities.js", "desktop/test/print-capabilities.test.js", "desktop/cups-ipp.js", "desktop/test/cups-ipp.test.js", "desktop/test/merge.test.js", "desktop/test/pdf-render.test.js", "desktop/test/print-color.test.js", "desktop/test/mobile-viewer.test.js", "merge.js", "pdf-render.js", "pdf-page-zoom.js", "print-color.js", "pwa-launch.js", "PRINTING-SOURCES.md", "tools/check-project.py", "tools/generate-sbom.py", "desktop/package-lock.json", "SBOM.spdx.json"):
        check((ROOT / target).is_file(), f"Missing expected security regression artifact: {target}")

    if ERRORS:
        print("PROJECT CHECK FAILED")
        for error in ERRORS:
            print(f" - {error}")
        return 1
    print("OK: 33 unique tools; HTML CSP, local scripts, progressive and phone-fit page previews with pinch zoom, PDF merge recovery, Delete Pages reader mode, Electron IPC guards, platform print capabilities, grayscale preparation and SPDX lockfile/vendor hashes validated.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
