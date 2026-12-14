import { useEffect, useRef, useState, useCallback } from "react";
import { defineWebExtension, strArg, type ToolRenderProps } from "@thinkrail/extension-sdk/web";
import { Button } from "@thinkrail/extension-sdk/ui/button";
import { cn } from "@thinkrail/extension-sdk/ui/utils";
import { RefreshCw, MousePointer2, Copy, Check, X, AlertTriangle, Globe, Loader2, PanelLeft, LayoutDashboard } from "lucide-react";
import type { ButtonIcon } from "@thinkrail/extension-sdk/ui/button";
import { IframeManager, type ViewportConfig, type PickedElementData } from "./iframe-loader";

const DEFAULT_VIEWPORTS: ViewportConfig[] = [
	{ name: "Mobile", width: 375, height: 812 },
	{ name: "Desktop", width: 1280, height: 900 },
	{ name: "A4 Print", width: 794, height: 1123, isPrint: true },
];

const DEFAULT_URL = "http://localhost:4321";

interface CanvasPickerResult {
	details?: {
		url: string;
		viewports: ViewportConfig[];
		html?: string;
		fetchError?: string;
	};
}

function getResultDetails(result: unknown): CanvasPickerResult["details"] {
	if (result && typeof result === "object" && "details" in result) {
		const details = (result as Record<string, unknown>).details;
		if (details && typeof details === "object") {
			return details as CanvasPickerResult["details"];
		}
	}
	return undefined;
}

function asButtonIcon(icon: React.ReactElement): ButtonIcon {
	return icon.type as ButtonIcon;
}

function rewriteHtmlUrls(html: string, baseUrl: string): string {
	const base = new URL(baseUrl);
	const origin = base.origin;

	return html
		.replace(/(href|src|action|data-src|poster|background)\s*=\s*["'](\/[^"']*)["']/gi, (match, attr, url) => {
			if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:") || url.startsWith("javascript:") || url.startsWith("mailto:") || url.startsWith("#")) {
				return match;
			}
			if (url.startsWith("//")) {
				return `${attr}="${base.protocol}${url}"`;
			}
			return `${attr}="${origin}${url}"`;
		})
		.replace(/url\(["']?(\/[^)"']*)["']?\)/gi, (match, url) => {
			if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:") || url.startsWith("//")) {
				return match;
			}
			return `url("${origin}${url}")`;
		})
		.replace(/<head[^>]*>/i, (match) => {
			if (html.includes("<base ")) return match;
			return `${match}<base href="${origin}/">`;
		});
}

export function CanvasPickerCard({ args, result, status }: ToolRenderProps) {
	const [url, setUrl] = useState(strArg(args, "url") || DEFAULT_URL);
	const resultDetails = getResultDetails(result);
	const [viewports, setViewports] = useState<ViewportConfig[]>(
		resultDetails?.viewports?.length ? resultDetails.viewports : DEFAULT_VIEWPORTS
	);
	const [showA4, setShowA4] = useState(resultDetails?.viewports?.some((v: ViewportConfig) => v.isPrint) ?? true);
	const [pickedElement, setPickedElement] = useState<PickedElementData | null>(null);
	const [changeRequest, setChangeRequest] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [copied, setCopied] = useState(false);
	const [iframeErrors, setIframeErrors] = useState<Record<string, string>>({});
	const [fetchedHtml, setFetchedHtml] = useState<string | null>(null);

	// Read HTML from tool result when it changes
	useEffect(() => {
		if (resultDetails?.html) {
			const rewritten = rewriteHtmlUrls(resultDetails.html, resultDetails.url);
			setFetchedHtml(rewritten);
			setIframeErrors({});
		} else if (resultDetails?.fetchError) {
			setIframeErrors((prev) => ({ ...prev, fetch: resultDetails.fetchError! }));
			setFetchedHtml(null);
		} else {
			setFetchedHtml(null);
		}
	}, [resultDetails]);

	const iframeManagerRef = useRef<IframeManager | null>(null);
	const initializedRef = useRef(false);

	useEffect(() => {
		iframeManagerRef.current = new IframeManager();
		iframeManagerRef.current.onPick((data) => {
			setPickedElement(data);
			setChangeRequest("");
		});
		iframeManagerRef.current.onError((viewportName: string, error: string) => {
			setIframeErrors((prev) => ({ ...prev, [viewportName]: error }));
		});

		return () => {
			iframeManagerRef.current?.destroy();
			iframeManagerRef.current = null;
		};
	}, []);

	useEffect(() => {
		if (!initializedRef.current) return;
		iframeManagerRef.current?.setConfig(url, viewports);
		setIframeErrors({});
	}, [url, viewports]);

	const setIframeRef = useCallback((viewportName: string) => (iframe: HTMLIFrameElement | null) => {
		if (iframe) {
			iframeManagerRef.current?.injectPickerScript(iframe, viewportName);
		}
	}, []);

	useEffect(() => {
		if (!initializedRef.current) {
			initializedRef.current = true;
			iframeManagerRef.current?.setConfig(url, viewports);
		}
	}, [url, viewports, showA4]);

	const handleReload = async () => {
		setIsLoading(true);
		setIframeErrors({});
		await iframeManagerRef.current?.reloadAll();
		setTimeout(() => setIsLoading(false), 500);
	};

	const handlePickerToggle = () => {
		const manager = iframeManagerRef.current;
		if (!manager) return;
		if (manager.getPickerActive()) {
			manager.deactivatePicker();
		} else {
			manager.activatePicker();
		}
	};

	const handleCopyToClipboard = async () => {
		if (!pickedElement) return;
		const instruction = formatAgentInstruction(pickedElement, changeRequest);
		try {
			await navigator.clipboard.writeText(instruction);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// Fallback: user can copy manually
		}
	};

	if (status === "error") {
		return (
			<div className="cvp:flex cvp:flex-col cvp:gap-4 cvp:p-4">
				<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:text-feedback-error">
					<X size={20} />
					<span className="tr-text-body">Failed to load canvas preview</span>
				</div>
				<pre className="cvp:p-3 cvp:bg-background-muted cvp:rounded cvp:overflow-auto tr-code-text-small">
					{strArg(result as Record<string, unknown>, "content[0].text") || "Unknown error"}
				</pre>
			</div>
		);
	}

	const visibleViewports = viewports.filter((vp) => !vp.isPrint || showA4);
	const manager = iframeManagerRef.current;
	const isPickerActive = manager?.getPickerActive() ?? false;
	const hasHtml = !!fetchedHtml;

	return (
		<div className="cvp:flex cvp:flex-col cvp:gap-4 cvp:w-full cvp:h-full" data-testid="canvas-picker-card">
			{/* Compact header with URL and global controls */}
			<div className="cvp:flex cvp:flex-wrap cvp:items-center cvp:justify-between cvp:gap-3 cvp:p-2 cvp:bg-background-subtle cvp:rounded-lg cvp:border cvp:border-border">
				<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:flex-1 cvp:min-w-0">
					<label htmlFor="cvp-url" className="tr-text-metadata cvp:text-text-muted cvp:whitespace-nowrap cvp:hidden sm:inline">
						Dev Server:
					</label>
					<input
						id="cvp-url"
						type="text"
						value={url}
						onChange={(e) => setUrl(e.target.value)}
						placeholder="http://localhost:4321"
						className={cn(
							"cvp:flex-1 cvp:min-w-0 cvp:px-3 cvp:py-2 cvp:bg-background cvp:border cvp:border-border cvp:rounded cvp:text-sm",
							"cvp:focus:outline-none cvp:focus:ring-2 cvp:focus:ring-primary cvp:focus:border-transparent"
						)}
						style={{ fontFamily: "var(--font-mono, ui-monospace, monospace)" }}
					/>
				</div>
				<div className="cvp:flex cvp:items-center cvp:gap-1">
					<Button
						variant="outline"
						size="s"
						iconLeft={isLoading ? asButtonIcon(<RefreshCw size={14} className="cvp:animate-spin" />) : asButtonIcon(<RefreshCw size={14} />)}
						onClick={handleReload}
						disabled={isLoading}
						title="Reload all viewports"
					/>
					<Button
						variant={isPickerActive ? "primary" : "outline"}
						size="s"
						iconLeft={asButtonIcon(<MousePointer2 size={14} />)}
						onClick={handlePickerToggle}
						disabled={!hasHtml}
						title={isPickerActive ? "Stop picking element" : "Pick element in viewports"}
					/>
					<label className="cvp:flex cvp:items-center cvp:gap-1 cvp:cursor-pointer cvp:hidden sm:inline" title="Toggle A4 Print viewport">
						<input
							type="checkbox"
							checked={showA4}
							onChange={(e) => setShowA4(e.target.checked)}
							className="cvp:w-4 cvp:h-4 cvp:accent-primary"
						/>
						<span className="tr-text-metadata cvp:text-text-muted">A4</span>
					</label>
				</div>
			</div>

			{/* Error banner */}
			{Object.keys(iframeErrors).length > 0 && (
				<div className="cvp:flex cvp:flex-wrap cvp:gap-2 cvp:p-2 cvp:bg-feedback-error/10 cvp:border cvp:border-feedback-error cvp:rounded-lg cvp:text-sm">
					<AlertTriangle size={14} className="cvp:text-feedback-error cvp:flex-shrink-0 cvp:mt-0.5" />
					<div className="cvp:flex-1 cvp:min-w-0 cvp:flex cvp:flex-col cvp:gap-1">
						<span className="tr-text-body cvp:text-feedback-error cvp:font-medium">Viewport errors:</span>
						{Object.entries(iframeErrors).map(([viewport, error]) => (
							<div key={viewport} className="cvp:flex cvp:gap-2 cvp:text-xs cvp:font-mono cvp:text-text-muted">
								<span className="cvp:font-medium">{viewport}:</span>
								<span className="cvp:break-all">{error}</span>
							</div>
						))}
					</div>
					<Button variant="ghost" size="s" onClick={handleReload}>
						<RefreshCw size={12} />
						Retry
					</Button>
				</div>
			)}

			{/* Viewport grid - responsive layout */}
			<div
				className="cvp:flex-1 cvp:flex cvp:flex-wrap cvp:gap-3 cvp:justify-center cvp:items-start cvp:p-1"
				style={{ overflow: "auto", minHeight: 0 }}
			>
				{visibleViewports.map((vp) => {
					const error = iframeErrors[vp.name];
					return (
						<div key={vp.name} className="cvp:flex cvp:flex-col cvp:gap-1 cvp:w-full cvp:max-w-[calc(100%-1rem)] sm:max-w-[calc(50%-1.5rem)] lg:max-w-[calc(33.333%-2rem)] cvp:min-w-[320px]">
							{/* Viewport header with picker toggle */}
							<div className="cvp:flex cvp:items-center cvp:justify-between cvp:gap-2 cvp:px-2 cvp:py-1 cvp:bg-background-muted cvp:rounded-t-lg cvp:border-b cvp:border-border">
								<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:flex-1 cvp:min-w-0">
									<span className="tr-text-metadata cvp:text-text-muted cvp:font-medium cvp:whitespace-nowrap cvp:truncate">
										{vp.name} ({vp.width}×{vp.height}{vp.isPrint ? "pt" : "px"})
									</span>
									{vp.isPrint && (
										<span className="cvp:px-1.5 cvp:py-0.5 cvp:bg-primary/10 cvp:text-primary cvp:rounded cvp:text-xs cvp:font-mono">PRINT</span>
									)}
								</div>
								{/* Per-viewport picker toggle */}
								<Button
									variant={isPickerActive ? "primary" : "ghost"}
									size="xs"
									iconLeft={asButtonIcon(<MousePointer2 size={12} />)}
									onClick={() => handlePickerToggle()}
									disabled={!hasHtml}
									title={isPickerActive ? "Stop picking" : "Pick element in this viewport"}
									className="cvp:h-6 cvp:px-2"
								/>
							</div>
							{/* Viewport iframe */}
							<div className="cvp:relative cvp:flex-1 cvp:min-h-[200px] cvp:bg-white cvp:rounded-b-lg cvp:border cvp:border-border cvp:overflow-hidden">
								{error && (
									<div className="cvp:absolute cvp:inset-0 cvp:flex cvp:items-center cvp:justify-center cvp:p-4 cvp:bg-feedback-error/5 cvp:border cvp:border-feedback-error cvp:text-center cvp:text-sm cvp:text-feedback-error" style={{ zIndex: 10 }}>
										<div className="cvp:max-w-[90%]">
											<AlertTriangle size={20} className="cvp:mx-auto cvp:mb-2" />
											<p className="cvp:font-medium">Failed to load</p>
											<p className="cvp:text-xs cvp:break-all cvp:mt-1">{error}</p>
										</div>
									</div>
								)}
								{!fetchedHtml && !error && (
									<div className="cvp:absolute cvp:inset-0 cvp:flex cvp:items-center cvp:justify-center cvp:p-4 cvp:bg-background-muted cvp:border cvp:border-border cvp:text-center cvp:text-sm cvp:text-text-muted" style={{ zIndex: 10 }}>
										<div className="cvp:max-w-[90%]">
											<Globe size={20} className="cvp:mx-auto cvp:mb-2 cvp:opacity-50" />
											<p className="cvp:font-medium">Waiting for HTML</p>
											<p className="cvp:text-xs cvp:mt-1">Click reload to fetch content</p>
										</div>
									</div>
								)}
								<iframe
									ref={setIframeRef(vp.name)}
									data-cvp-viewport={vp.name}
									srcdoc={fetchedHtml || ""}
									style={{
										width: "100%",
										height: "100%",
										border: "none",
										background: "white",
									}}
									sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
									title={`${vp.name} preview`}
								/>
							</div>
						</div>
					);
				})}
			</div>

			{/* Picked element panel - collapsible at bottom */}
			{pickedElement && (
				<div className="cvp:flex cvp:flex-col cvp:gap-3 cvp:p-3 cvp:bg-background-subtle cvp:rounded-lg cvp:border cvp:border-border cvp:max-h-[40vh] cvp:overflow-y-auto">
					<div className="cvp:flex cvp:items-start cvp:justify-between cvp:gap-3 cvp:flex-wrap">
						<div className="cvp:flex-1 cvp:min-w-0">
							<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:flex-wrap">
								<span className="tr-code-text-small cvp:font-mono cvp:text-primary cvp:break-all cvp:max-w-[60%]">
									{pickedElement.selector}
								</span>
								<span className="tr-text-metadata cvp:text-text-muted cvp:whitespace-nowrap cvp:bg-background cvp:px-2 cvp:py-0.5 cvp:rounded">
									{pickedElement.viewport}
								</span>
							</div>
							{pickedElement.textSnippet && (
								<p className="tr-text-body cvp:text-text-default cvp:mt-1 cvp:line-clamp-2 cvp:max-w-[80%]">
									{pickedElement.textSnippet}
								</p>
							)}
						</div>
						<Button
							variant="outline"
							size="s"
							iconLeft={asButtonIcon(copied ? <Check size={14} /> : <Copy size={14} />)}
							onClick={handleCopyToClipboard}
						>
							{copied ? "Copied" : "Copy selector"}
						</Button>
					</div>

					{/* Styles & Tokens - horizontal layout for sidebar */ }
					<div className="cvp:grid cvp:grid-cols-2 cvp:gap-3 cvp:text-xs">
						<div>
							<span className="tr-text-metadata cvp:text-text-muted cvp:block cvp:mb-1">Styles</span>
							<div className="cvp:space-y-1 cvp:max-h-[200px] cvp:overflow-y-auto">
								{Object.entries(pickedElement.styles).map(([prop, value]) => (
									<div key={prop} className="cvp:flex cvp:gap-2 cvp:flex-wrap">
										<span className="cvp:font-mono cvp:text-text-muted cvp:min-w-[110px] cvp:shrink-0">{prop}:</span>
										<span className="cvp:font-mono cvp:text-text-default cvp:break-all cvp:flex-1">{value}</span>
										{pickedElement.tokens[prop] && (
											<span className="cvp:px-1.5 cvp:py-0.5 cvp:bg-primary/10 cvp:text-primary cvp:rounded cvp:font-mono cvp:text-[10px] cvp:whitespace-nowrap">
												token: {pickedElement.tokens[prop]}
											</span>
										)}
									</div>
								))}
								{Object.keys(pickedElement.styles).length === 0 && (
									<span className="tr-text-metadata cvp:text-text-muted">No relevant styles</span>
								)}
							</div>
						</div>
						<div>
							<span className="tr-text-metadata cvp:text-text-muted cvp:block cvp:mb-1">Design Tokens</span>
							<div className="cvp:space-y-1 cvp:max-h-[200px] cvp:overflow-y-auto">
								{Object.entries(pickedElement.tokens).map(([prop, token]) => (
									<div key={prop} className="cvp:flex cvp:gap-2 cvp:flex-wrap">
										<span className="cvp:font-mono cvp:text-text-muted cvp:min-w-[110px] cvp:shrink-0">{prop}:</span>
										<span className="cvp:font-mono cvp:text-primary cvp:break-all cvp:flex-1">{token}</span>
									</div>
								))}
								{Object.keys(pickedElement.tokens).length === 0 && (
									<span className="tr-text-metadata cvp:text-text-muted">No matching tokens</span>
								)}
							</div>
						</div>
					</div>

					{/* Change request input */}
					<div className="cvp:flex cvp:flex-col cvp:gap-2 cvp:pt-2 cvp:border-t cvp:border-border">
						<label className="tr-text-metadata cvp:text-text-muted">Change request:</label>
						<textarea
							value={changeRequest}
							onChange={(e) => setChangeRequest(e.target.value)}
							placeholder="E.g. 'Make text larger and use --color-primary instead of blue'"
							rows={2}
							className={cn(
								"cvp:w-full cvp:px-3 cvp:py-2 cvp:bg-background cvp:border cvp:border-border cvp:rounded cvp:text-sm",
								"cvp:focus:outline-none cvp:focus:ring-2 cvp:focus:ring-primary cvp:focus:border-transparent",
								"cvp:resize-y cvp:min-h-[50px]"
							)}
						/>
						<Button
							variant="primary"
							size="s"
							iconLeft={asButtonIcon(<Copy size={14} />)}
							onClick={handleCopyToClipboard}
							disabled={!changeRequest.trim()}
						>
							Copy instruction to clipboard
						</Button>
					</div>
				</div>
			)}

			{/* Empty state */}
			{!pickedElement && status === "done" && !hasHtml && (
				<div className="cvp:flex cvp:flex-col cvp:items-center cvp:justify-center cvp:flex-1 cvp:p-8 cvp:text-center cvp:text-text-muted">
					<Globe size={48} className="cvp:mb-3 cvp:opacity-30" />
					<p className="tr-text-body cvp:max-w-[80%]">Enter a dev server URL and click Reload to preview</p>
				</div>
			)}

			{/* Ready state - no element picked yet */}
			{!pickedElement && status === "done" && hasHtml && (
				<div className="cvp:flex cvp:flex-col cvp:items-center cvp:justify-center cvp:p-8 cvp:text-center cvp:text-text-muted">
					<MousePointer2 size={32} className="cvp:mb-2 cvp:opacity-50" />
					<p className="tr-text-body">Click "Pick element" in any viewport header, then hover/click to inspect</p>
				</div>
			)}
		</div>
	);
}

function formatAgentInstruction(element: PickedElementData, changeRequest: string): string {
	const lines = [
		"## Selected element for change",
		"",
		`**Selector:** \`${element.selector}\``,
		`**Viewport:** ${element.viewport}`,
		element.textSnippet ? `**Text:** "${element.textSnippet}"` : "",
		"",
		"### Current computed styles",
		...Object.entries(element.styles).map(([prop, value]) => `- ${prop}: ${value}`),
		"",
		"### Matching design tokens (from :root)",
		...Object.entries(element.tokens).map(([prop, token]) => `- ${prop} → ${token}`),
		"",
		"---",
		"",
		"## Change request",
		changeRequest || "(none specified)",
		"",
		"---",
		"",
		"> **Rule:** Use **only existing design tokens** from the list above. If a required token is missing, **ask** before inventing new values.",
	];

	return lines.filter(Boolean).join("\n");
}

export default defineWebExtension({
	name: "thinkrail-ext-canvas-picker",
	toolRenderers: {
		canvas_picker: {
			renderer: CanvasPickerCard,
			options: {
				prominence: "primary",
				defaultExpanded: true,
				width: "content",
				dock: true,
				summary: ({ args, result }) => {
					const url = strArg(args, "url") || "localhost";
					const resultDetails = getResultDetails(result);
					const count = resultDetails?.viewports?.length ?? 3;
					return `Canvas preview: ${url} (${count} viewports)`;
				},
			},
		},
	},
});