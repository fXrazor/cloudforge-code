import { agentOnCanvas, agentRef, type AgentCanvasCall } from './agentCanvas.ts';
import { KanbanContext, type KanbanHost } from './KanbanBoard.tsx';
import { noTables, TableContext, tableHost } from './tableHost.ts';
import { tableItem } from './schema.ts';
import { freeName } from './columnTypes.ts';
import { SchemaPanel } from './SchemaPanel.tsx';
import { drawSchemaText, schemaSize } from './schemaDrawing.ts';
import { schemaKind, type SchemaLanguage } from './schemaText.ts';
import { resolveTag } from './noteTags.ts';
import { ControlTips } from './ControlTips.tsx';
import { engineForChoice, type DeployEngineChoice } from './deployCopy.ts';
import { withoutExtraFieldValue } from './additionalTerraform.ts';
import { existingDataLabel, existingDataSettings, existingOsDiskPatch, findExistingDataSource } from './existingCloud.ts';
import { looksLikeTerraform } from '../../src/templates/pastedTerraform.ts';
import { knownArmType, type AzureExistingResourceInfo, type AzureExistingResourcesPayload } from '../../src/canvas/existingCloudResources.ts';
import { IdentityReviewDialog } from './IdentityReviewDialog.tsx';
import { patternResources, type IdentityPattern } from './identityPatterns.ts';
import { directoryLookup } from './identityCatalogue.ts';
import { identityReview } from './identityReview.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { canvasUndoFromKey } from './canvasUndoKey.ts';
import { readPenSettings, rememberPenSettings, type PenSettings } from './penSettings.ts';
import { endpointElementId, remapEndpoint } from './connectionEndpoints.ts';
import { VariablePanel } from './VariablePanel.tsx';
import { INPUT_NEEDS_VALUE, inputFindings, inputOfFinding, isInputFinding } from './inputFindings.ts';
import { InputContext, useStudioInputs } from './StudioInputs.tsx';
import { requestAddCloudImport, requestAddTerraform, requestCloudImport, type AddedTerraform } from './inputFiles.ts';
import { exportableArchitecture, withoutPlainSecrets } from './variables.ts';
import { newShapeColours, shapeSize, type ShapeId } from './shapes.ts';
import { storedShapeLook } from './shapeLook.ts';
import { flushSync } from 'react-dom';
import { evaluateSaveReadiness } from './changeReview.ts';
import { canSaveDirectly } from './directSave.ts';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { catalogRevision, clearFormAttributes, ensureTypes, subscribeCatalog } from './cloudlab-core/catalog/index.ts';
import { registerLiveFormSchema } from './providerCatalogue.ts';
import type { ReactFlowInstance, Viewport } from '@xyflow/react';
import { canvasElements } from './canvasOperations.ts';
import { MakeReal } from './BlockTools.tsx';
import { blockItem, blocks, blocksIn, isBlockId, realBlocks } from './blocks.ts';
import { architectureInView, withView } from './savedViews.ts';
import {
	createHistory, historyReducer, MAX_STEPS, type HistoryStepMeta, type Resource, type BoardItem, type DesignMode,
	type Position, type Provider, type ResourceKind, type CatalogueEntry, type Architecture, type Action
} from './model.ts';
import { largeEstateArchitecture } from './largeEstateFixture.ts';
import { fitResourceContainers } from './resourceHierarchy.ts';
import { availableRegion } from './regionMatch.ts';
import { useCanvasPicture } from './useCanvasPicture.ts';
import { providerNames, blankArchitecture, defaultRegionFor, placementRegionFor, providerRegions, resourceDefinition, sampleArchitecture } from './fixture.ts';
import { StartScreen } from './StartScreen.tsx';
import { clearStartCanvasDraft, hasStartCanvasContent, loadStartCanvasDraft, saveStartCanvasDraft } from './startCanvasDraft.ts';
import { NewProjectDialog, type ProjectSetupChoices } from './NewProjectDialog.tsx';
import { drawTerraform } from './canvasCommand.ts';
import { SketchBar } from './SketchBar.tsx';
import { portableSketch, readSketch, sketchProject, sketchResourceCount, terraformForSketch } from './sketchProject.ts';
import { NEW_SKETCH_NAME, projectStarterFiles, SKETCH_SAVE_DELAY_MS } from './quickSketch.ts';
import type { CanvasNode } from './ResourceNode.tsx';
import type { DesignEdgeType } from './DesignEdge.tsx';
import { ResourceFields } from './ResourceFields.tsx';
import { ResourceWorkspace } from './ResourceWorkspace.tsx';
import { ResourceCatalogue } from './ResourceCatalogue.tsx';
import { DesignCanvas } from './DesignCanvas.tsx';
import { defaultGraphPresentation, graphEditAllowed, graphPresentationReducer, parseGraphPresentation, serialiseGraphPresentation } from './graphPresentation.ts';
import { estateArchitecture } from './estateFixture.ts';
import { globeSampleArchitecture } from './globe/globeFixture.ts';
import { hubSpokeArchitecture } from './graphFixtures.ts';
import { CodePanel } from './CodePanel.tsx';
import { StudioTheme, warmCodeEditor, type RevealCode } from './CodeEditor.tsx';
import { ModuleImport, type ModuleRequest, type ModuleReference } from './ModuleImport.tsx';
import { catalogueResource } from './newResource.ts';
import { DialogSaveLine, LoadingView, WorkingLine } from './Loading.tsx';
import { whileWorking } from './working.ts';
import { loadCatalogue, paletteEntries, registerServiceTypes, withCatalogueIcons } from './catalogue.ts';
import { catalogueIconsSnapshot, subscribeCatalogueIcons } from './coreIcons.ts';
import { ArchitectureOverview } from './ArchitectureOverview.tsx';
import { VisualTopbar } from './VisualTopbar.tsx';
import { ArrowLeft, LoaderCircle, Scan, PanelsTopLeft, PanelRightClose, Code2, ListTree, Boxes, Variable, AlertCircle, FileCode2, LogOut, Rocket, History, Trash2, PanelLeft } from 'lucide-react';
import { ElementAppearance } from './ElementAppearance.tsx';

function drawingKindLabel(item: BoardItem): string {
	return item.table ? 'Table' : item.kanban ? 'Board' : { note: 'Sticky note', text: 'Text', frame: 'Frame', shape: 'Shape', ink: 'Drawing', icon: 'Icon' }[item.kind] ?? 'Element';
}
import { PaneResizeHandle } from './PaneResizeHandle.tsx';
import { architectureDiagnostics, type Diagnostic } from './diagnostics.ts';
import { IssuesPanel, focusResourceField } from './IssuesPanel.tsx';
import { useNameReference } from './referenceRepairs.ts';
import { FieldIssuesContext } from './FieldIssueMarker.tsx';
import { fieldIssueIndex, NO_FIELD_ISSUES } from './fieldIssues.ts';
import { SessionHistory } from './SessionHistory.tsx';
import { canvasPicture } from './canvasPicture.ts';
import { pinStep, sessionStepRows, type SessionPin } from './stepLabels.ts';
import { nextFreeRange, subnetRangeFieldBinding, subnetSeedSettings } from './networkAddressing.ts';
import { bindingKey, type FieldTarget } from './fieldBindings.ts';
import { DeployPanel } from './DeployPanel.tsx';
import { visualDescendants, visualResourcePlacement } from './resourceHierarchy.ts';
import { scopeForCaption } from './frameScope.ts';
import { applyPolicy, policyKind, type Json } from './policyDocuments.ts';
import { templateAttribute, templateName, type PolicyTemplate } from './policyTemplates.ts';
import { buildAssociation, type AssociationOption } from './resourceLinks.ts';
import { workflowTemplate } from './workflowTemplate.ts';
import { conversationKey } from '../../src/canvas/studioAi.ts';
import { StudioAssistant, type ChatAsk } from './StudioAssistant.tsx';
import { AskAi, type AskAiHost } from './AskAi.tsx';
import { askable, canvasTag } from './askAi.ts';
import { MAX_CANVAS_TAGS } from '../../src/canvas/studioAi.ts';
import { GuidedPreview, type Preview } from './GuidedPreview.tsx';
import { CloudChanges, CloudDecision, CloudDeletion } from './CloudChanges.tsx';
import type { CloudDriftView } from '../../src/deploy/cloudDrift.ts';
import { deployChanges } from './deployChanges.ts';
import type { GraphChanges } from './changes/ChangesPanel.tsx';
import { createHostBridge, type HostDeployStateSummary, type HostDeployTargetSummary, type HostDeploymentView, type HostCostBadges, type HostCanvasAgentMark, type HostCanvasAgentPlayer, type HostCanvasComments, type HostSketchSummary, type HostProjectSetup, type HostAwsAvailabilityZonesPayload, type HostAwsEksVersionsPayload, type HostAwsInstanceTypesPayload, type HostAwsRdsOfferingsPayload, type HostAwsVpcsPayload, type HostAzureAksVersionsPayload, type HostAzureDiskSkusPayload, type HostAzurePostgresSkusPayload, type HostAzureResourceGroupsPayload, type HostAzureStorageSkusPayload, type HostAzureVmImagesPayload, type HostAzureVmSizesPayload, type HostAzureVmPricesPayload, type HostCloudRegionsPayload, type HostDependencyReport, type HostDetectedEngine, type HostDraftSaveError, type HostDraftSavePreview, type HostEngineInitOfflineReport, type HostEnginePlanReport, type HostEngineValidateReport, type HostSaveAllPreview, type HostExportAuditReport, type HostGcpGkeVersionsPayload, type HostGcpMachineTypesPayload, type HostGcpNetworksPayload, type HostGcpSqlTiersPayload, type HostGcpZonesPayload, type HostGraphSnapshot, type HostModuleInspection, type HostNotice, type HostOfflineMirrorReadiness, type HostStartContext, type HostValidationRun } from './webviewBridge.ts';
import { schemaKey, type LiveSchemaMap } from './liveSchema.ts';
import { parseSchemaPreview, type SchemaPreview } from './resourceDraft.ts';
import { hydrateResourceValues, parseResourceValues, type FileResourceValues, type FileVariable, type FileVariableSource } from './resourceValues.ts';
import type { FileOutput } from './outputs.ts';
import { buildOutputsProvenance, buildVariableProvenance } from './variableProvenance.ts';
import { OutputsPanel } from './OutputsPanel.tsx';
import { catalogueEstimate, createRekeyer, resourceIdentity, snapshotIdMap, viewStateIdMap } from './resourceIdentity.ts';
import { makeRoomForDrawnCopies } from './roomForCopies.ts';
import { applyTemplateLayout, buildTemplateLayout, parseTemplateLayout, templateLayoutAddresses, type TemplateLayout } from './templateLayout.ts';
import { chooseTheme, workbenchTheme, type CanvasThemeChoice } from './canvasTheme.ts';
import { runEditCommand } from './editCommand.ts';
import { type SaveAllBatchEntry, buildDraftSavePayload, buildHostViewState, canvasDiffersFromFiles, changedFilePayloads, planSaveAllBatch, savePreviewMatchesDisk, baselineAfterEmptySavePreview, continuesArchitecture, makeRoomForCopies, drawsMoreCopies, placeOnCanvas, refreshPrevious, adoptSavedFiles, withoutRemovals, withUnsavedRemovals, defaultTargetTfFile, projectGraphSnapshotToArchitecture, projectHostDiagnostics, sanitizeDraftTfFileName } from './serviceAdapter.ts';
import { projectSourceFiles, resourceSourceFile, terraformCode } from './terraformProjection.ts';
import { DraftSaveDialog } from './DraftSaveDialog.tsx';
import { SaveAllDialog } from './SaveAllDialog.tsx';
import { SourceConflictDialog } from './SourceConflictDialog.tsx';
import { acknowledgeSaved, openConflicts, refreshConflicts, withUndecided, type SourceFieldConflict } from './sourceConflicts.ts';
import { openGraphRefresh } from './graphRefresh.ts';
import { formatLiveProjectionBanner, initialLiveProjectionState, reduceLiveProjectionState, type LiveProjectionState } from './liveProjectionState.ts';
import { buildChangeReviewSummary } from './changeReview.ts';
import { autoSaveFeedback, needsSaveAttention, beginAutoSave, canBeginAutoSave, createAutoSaveQueueState, enqueueAutoSave, isAutoSaveSuperseded, noteAutoSaveApplied, noteAutoSavePreviewReady, noteAutoSaveRevisionObserved, noteAutoSaveScopeChanged, noteAutoSaveSuperseded, noteAutoSaveFailed, noteAutoSaveReconnected, errorsFromEdit, findingKey, AUTO_SAVE_RETRIES, suspendAutoSavePreview, shouldBlockAutoSaveApply, type AutoSaveOutcome, type AutoSaveQueueState } from './autoSaveQueue.ts';
import { evaluateArchitectureGuidance, evaluateResourceGuidance, type GuidanceAction } from './nextStepGuidance.ts';
import type { IssueSeverityFilter } from './IssuesPanel.tsx';
import { missingProjectFiles, newResourceFile, organiseBlocks, parseScaffoldInventory, splitAdvice, variableTerraformEdits, type ScaffoldInventory } from './projectFiles.ts';
import { CloudImportDialog, cloudListKey } from './CloudImportDialog.tsx';
import type { CloudImportAnswer, CloudImportRequest, CloudInventory, CloudName } from '../../src/canvas/cloudInventory.ts';
import { OrganiseFilesDialog } from './OrganiseFilesDialog.tsx';
import { ComponentLibrary } from './ComponentLibrary.tsx';
import { clearSpot, componentBounds, componentBoxes, componentName, makeComponent, parseComponent, placeComponent, readLocalComponents, writeLocalComponents, type Component } from './components.ts';
import { fitArchitecture, showPart } from './fitCanvas.ts';
import { addedSummary, detectAddedIds } from './blockAdded.ts';
import { slideFrameSize } from './slideFrames.ts';
import { downloadSvg, presentationSvg } from './exportPresentation.ts';
import { isLibraryIconPath } from './iconLibrary.ts';
import { ChatBar, CommandBar, DrawOffers } from './CommandBar.tsx';
import { AgentNews } from './AgentNews.tsx';
import { ChangeAsk } from './ChangeAsk.tsx';
import { followEdits, type AgentEdit } from './liveChanges.ts';
import { OpenComments, OpenDoc } from './DocCard.tsx';
import { ExplainDesign } from './WhatIsThis.tsx';
import { CommentPanel, type CanvasAnswered, type CanvasAsking } from './CommentPanel.tsx';
import { commentTarget } from './canvasAsk.ts';
import type { EditResult } from './canvasEdits.ts';
import { DocPanel } from './DocPanel.tsx';
import { pageAsker, type PageHelp } from './pageAsker.ts';
import { DocumentView } from './DocumentView.tsx';
import { isPackedDocument, type PackedDocument } from './securePackage.ts';
import { findElement, pageBacklinks, pageElements, pageRef, projectPage, type ProjectPage } from './pageLinks.ts';
import { pageFrom } from './pageFrom.ts';
import { resizeBounds } from './resizeGeometry.ts';
import { PatternLibrary } from './PatternLibrary.tsx';
import { patternDrawing } from './designPatterns.ts';
import { DiagramLibrary } from './DiagramLibrary.tsx';
import { diagramDrawing } from './diagramTemplates.ts';
import { docCard, docKinds, type DocKind } from './elementDocs.ts';
import { linkedFiles, LinkedPages, PickProjectPage, ProjectPages, type PageState } from './projectPages.ts';
import { editorRef } from '../../src/documents/pageModel.ts';
import type { ToCanvasPages } from '../../src/documents/pageProtocol.ts';
import { quickAddDefaultProvider } from './quickAdd.ts';
import { loadIconLibrary } from './iconLibrary.ts';
import { drawingFromDrawio, iconMatcher, isDrawio } from './drawio.ts';
import { isOwnShape, ownShape, ownShapesLimit } from './ownShapes.ts';
import { diagramFromMermaid, isMermaid } from './mermaid.ts';
import { newSwimlanes } from './swimlanes.ts';
import { applyBundleLayout, buildProjectBundle, bundleConflicts, parseBundledArchitecture, readProjectBundle, toBase64 } from './projectBundle.ts';
import { resourceTitle } from './resourceNaming.ts';

// Loaded on first use so they stay out of the code the Studio parses when it opens.
const TechnicalGraph = lazy(() => import('./TechnicalGraph.tsx').then(module => ({ default: module.TechnicalGraph })));
const SendDocument = lazy(() => import('./SecureShare.tsx').then(module => ({ default: module.SendDocument })));
const OpenDocument = lazy(() => import('./SecureShare.tsx').then(module => ({ default: module.OpenDocument })));
const DeploymentCentre = lazy(() => import('./DeploymentCentre.tsx').then(module => ({ default: module.DeploymentCentre })));

/** A template layout from the host, waiting for the resources the template added. */
interface PendingTemplateLayout {
	readonly architectureId: string;
	readonly templateName: string;
	readonly layout: TemplateLayout;
	readonly remaps: Readonly<Record<string, string>>;
	readonly placement: 'beside' | 'asIs';
	readonly since: number;
}

const TEMPLATE_LAYOUT_WAIT_MS = 30_000;

/** The look of the workbench. In a browser of its own, Studio starts light. */
function readWorkbenchTheme(isHosted: boolean): 'light' | 'dark' {
	return isHosted && typeof document !== 'undefined' ? workbenchTheme(document.body.classList) : 'light';
}

/** Smallest right panel width: the Code, Issues, History and Deploy tabs fit on one row. */
const INSPECTOR_MIN_WIDTH = 440;

export function Studio() {
	const hostBridge = useMemo(() => createHostBridge(), []);
	const projectPages = useMemo(() => new ProjectPages(), []); const [pageStates, setPageStates] = useState<ReadonlyMap<string, PageState>>(new Map());
	const pageNews = useRef<(news: Extract<ToCanvasPages, { type: 'canvasPageKept' | 'canvasPagePicked' | 'canvasNote' }>) => void>(undefined);
	const pageAsks = useMemo(() => pageAsker(ask => hostBridge.post({ type: 'pageAsk', ask }), id => hostBridge.post({ type: 'pageStop', id })), [hostBridge]);
	useEffect(warmCodeEditor, []);
	const lastHistoryOpRef = useRef<string>('');
	const [history, rawDispatch] = useReducer(historyReducer, undefined, () => createHistory(hostBridge.isHosted ? blankArchitecture() : previewSample()));
	// Coalesce typing only while the same control owns focus. A second field,
	// another focus session or an undo starts a different logical change.
	const typingGroup = useRef(0);
	useEffect(() => {
		const separate = () => { typingGroup.current++; };
		document.addEventListener('focusin', separate);
		return () => document.removeEventListener('focusin', separate);
	}, []);
	const dispatch = useCallback((action: Action) => {
		lastHistoryOpRef.current = action.type;
		const field = document.activeElement;
		if (action.type === 'update' && (field instanceof HTMLTextAreaElement ||
			(field instanceof HTMLInputElement && ['text', 'number', 'search', 'url', 'email'].includes(field.type)))) {
			rawDispatch({ ...action, typingGroup: typingGroup.current });
			return;
		}
		rawDispatch(action);
	}, []);
	// The browser version keeps the drawing over a reload; an emptied canvas brings the sample back.
	useEffect(() => {
		if (hostBridge.isHosted || !history.past.length) { return; }
		const timer = setTimeout(() => saveStartCanvasDraft(history.present), 400);
		return () => clearTimeout(timer);
	}, [hostBridge, history]);
	// Graph presentation (lens, layout, pins, expansion) is never part of architecture history.
	const [graphPresentation, presentGraph] = useReducer(graphPresentationReducer, defaultGraphPresentation);
	const [pen, setPenSettings] = useState(readPenSettings);
	const changePen = useCallback((next: PenSettings) => { setPenSettings(next); rememberPenSettings(next); }, []);
	const graphEdit = useCallback((action: Action) => { if (graphEditAllowed(action)) { dispatch(action); } }, []);
	const [mode, setMode] = useState<DesignMode>('visual');
	const modeRef = useRef(mode); modeRef.current = mode;
	/** The Technical view shows the changes itself, so their panel stays closed. */
	const changesShownRef = useRef(false); const changesShown = mode === 'technical' && graphPresentation.overlay === 'plan'; changesShownRef.current = changesShown;
	// The canvas follows the workbench until its own light or dark button makes it different.
	const [followedTheme, setFollowedTheme] = useState(() => readWorkbenchTheme(hostBridge.isHosted));
	const [themeChoice, setThemeChoice] = useState<CanvasThemeChoice>('workbench');
	const theme = themeChoice === 'workbench' ? followedTheme : themeChoice;
	useEffect(() => {
		if (!hostBridge.isHosted) { return; }
		const observer = new MutationObserver(() => setFollowedTheme(readWorkbenchTheme(true)));
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, [hostBridge]);
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const selectedId = selectedIds.length === 1 ? selectedIds[0] : '';
	const setSelectedId = useCallback((id: string) => setSelectedIds(id ? [id] : []), []);
	const [search, setSearch] = useState('');
	const [workspaceOpen, setWorkspaceOpen] = useState(false);
	const [workspaceResourceId, setWorkspaceResourceId] = useState('');
	const [overview, setOverview] = useState(true);
	const [pendingModule, setPendingModule] = useState<{ architectureId: string; reference: ModuleReference }>();
	const [moduleRequest, setModuleProvider] = useState<ModuleRequest>();
	const [libraryProvider, setLibraryProvider] = useState<Provider>();
	// Canvas first: on phone-width screens the library starts closed instead of covering the canvas.
	const [libraryOpen, setLibraryOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia?.('(max-width: 760px)').matches);
	const [libraryTab, setLibraryTab] = useState<'resources' | 'templates'>('resources');
	/** Line to show in the Code tab when a field's Edit in Terraform is chosen. */
	const [codeReveal, setCodeReveal] = useState<RevealCode>();
 const [shapesOpen, setShapesOpen] = useState(false);
	const [componentsOpen, setComponentsOpen] = useState(false);
	const [componentHome, setComponentHome] = useState<{ project?: string; loose?: number }>({});
	const [components, setComponents] = useState<readonly Component[]>(() => hostBridge.isHosted ? [] : readLocalComponents());
	const [namingComponent, setNamingComponent] = useState<string>();
  const shapesOnly = useRef(false);
 function openShapes() { setComponentsOpen(false); setPatternsOpen(false); if (!shapesOpen || !libraryOpen) { shapesOnly.current = !libraryOpen; } setDetailTab('form'); setOverview(true); setLibraryOpen(true); setShapesOpen(true); }
	const [inspectorOpen, setInspectorOpen] = useState(false);
	const [libraryWidth, setLibraryWidth] = useState(346);
	const [inspectorWidth, setInspectorWidth] = useState(INSPECTOR_MIN_WIDTH);
 const [detailTab, setDetailTab] = useState<'form' | 'code' | 'issues' | 'deploy' | 'history'>('form');
 const [issueFilter, setIssueFilter] = useState<IssueSeverityFilter>('all');
 const [inspectorCategory, setInspectorCategory] = useState<'resources' | 'variables' | 'outputs'>('resources');
 const [detailsWidth, setDetailsWidth] = useState(INSPECTOR_MIN_WIDTH);
	const [pendingField,setPendingField]=useState<Diagnostic>();
	type ActionNotice = { readonly text: string; readonly tone: 'info' | 'added' | 'error'; readonly canUndo?: boolean; readonly id: number };
	const noticeSeq = useRef(0);
	const [notice, setNotice] = useState<ActionNotice | null>(() => {
		const initial = hostBridge.isHosted ? 'Connecting to CloudForge workspace…' : loadStartCanvasDraft() ? 'Your drawing from last time' : 'Sample architecture loaded';
		return { text: initial, tone: 'info', id: ++noticeSeq.current };
	});
	const [noticePinned, setNoticePinned] = useState(false);
	const [srMessage, setSrMessage] = useState('');
	const setMessage = useCallback((text: string, options?: { tone?: 'info' | 'added' | 'error'; canUndo?: boolean }) => {
		if (!text) { setNotice(null); return; }
		const id = ++noticeSeq.current;
		setNotice({ text, tone: options?.tone ?? 'info', canUndo: options?.canUndo, id });
		setSrMessage(text);
	}, []);
	const setErrorNotice = useCallback((text: string) => setMessage(text, { tone: 'error' }), [setMessage]);
	const [addedPulse, setAddedPulse] = useState<{ readonly ids: readonly string[]; readonly token: number }>();
	const pulseSeq = useRef(0);
	const pendingAddActorRef = useRef<string | undefined>(undefined);
	const [assistantOpen, setAssistantOpen] = useState(false);
	const [assistant, setAssistant] = useState<import('../../src/canvas/studioAi.ts').StudioState>();
	const [assistantStart, setAssistantStart] = useState('');
	/** The elements the chat is about, and what was asked about them on the canvas. */
	const [chatIds, setChatIds] = useState<readonly string[]>([]); const [chatAsk, setChatAsk] = useState<ChatAsk>();
	const [changeAsks, setChangeAsks] = useState<import('../../src/canvas/studioAi.ts').ChangeAsks>();
	const [buildDraft, setBuildDraft] = useState<import('../../src/canvas/studioAi.ts').BuildDraft | null>(null);
	const [docId, setDocId] = useState(''); const [documentOpen, setDocumentOpen] = useState(false); const [sending, setSending] = useState<{ only?: string }>(); const [received, setReceived] = useState(''); const [patternsOpen, setPatternsOpen] = useState(false); const [diagramsPicked, setDiagramsPicked] = useState(false); const [presenting, setPresenting] = useState(false);
	const closeAssistant = () => {
		setAssistantOpen(false); setAssistantStart(''); setChatIds([]); setChatAsk(undefined);
		document.querySelector<HTMLElement>('main.canvas')?.focus();
	};
	const [hostSnapshot, setHostSnapshot] = useState<HostGraphSnapshot | null>(null);
	const assistantScope = hostSnapshot ? conversationKey(hostSnapshot) : '';
	useEffect(() => { setAssistant(undefined); setChatIds([]); setChatAsk(undefined); }, [assistantScope]);
	const [sessionPins, setSessionPins] = useState<readonly SessionPin[]>([]);
	// Pins belong to one architecture's session, like the step list.
	useEffect(() => { setSessionPins([]); }, [hostSnapshot?.architectureId]);
	// Each snapshot gets a picture of the whole canvas once it is drawn. An empty one is not tried again.
	useEffect(() => {
		const bare = sessionPins.find(pin => pin.picture === undefined);
		if (!bare) { return; }
		const keep = (picture: string) => setSessionPins(pins => pins.map(pin => pin.id === bare.id ? { ...pin, picture } : pin));
		void canvasPicture(bare.architecture, theme, undefined).then(content => keep(content ? `data:image/webp;base64,${content}` : ''), () => keep(''));
	}, [sessionPins, theme]);
	/** The step after which the files last matched the canvas; null is the start of the session. */
	const [savedMeta, setSavedMeta] = useState<HistoryStepMeta | null>(null);
	const savedStep = useMemo(() => {
		if (!savedMeta) { return history.past.length < MAX_STEPS ? 0 : undefined; }
		const at = [...history.steps?.past ?? [], ...history.steps?.future ?? []].indexOf(savedMeta);
		return at < 0 ? undefined : at + 1;
	}, [history, savedMeta]);
	const [startContext, setStartContext] = useState<HostStartContext | null>(null);
	// 'Start drawing' hides the start screen; the canvas becomes an architecture when it is saved.
	const [drawing, setDrawing] = useState(false);
	/** The quick sketch on the start canvas. The host keeps a draft only while it is open; Save sketch keeps it for good. */
	type OpenSketch = { readonly id?: string; readonly key: number; readonly name: string; readonly draft: boolean; readonly file?: string; readonly savedAt?: number };
	const sketchKeyRef = useRef(Date.now());
	const [sketch, setSketchState] = useState<OpenSketch | null>(null);
	const sketchRef = useRef<OpenSketch | null>(null);
	const setSketch = useCallback((next: OpenSketch | null) => { sketchRef.current = next; setSketchState(next); }, []);
	const [sketchSaving, setSketchSaving] = useState(false);
	const [sketchError, setSketchError] = useState('');
	const [sketchLists, setSketchLists] = useState<{ readonly recent: readonly HostSketchSummary[]; readonly deleted: readonly HostSketchSummary[] }>({ recent: [], deleted: [] });
	/** One sketch save at a time: a change made while one is in flight is saved when it returns. */
	const sketchSaveRef = useRef<{ inFlight: boolean; again: boolean; saved: Architecture | null }>({ inFlight: false, again: false, saved: null });
	const [setupOpen, setSetupOpen] = useState(false);
	const [setupBusy, setSetupBusy] = useState(false);
	const [setupError, setSetupError] = useState('');
	/** The architecture last loaded from the service; the draft is modified when the present differs from it. */
	const [hostBaseline, setHostBaseline] = useState<Architecture | null>(null);
	const hostBaselineRef = useRef<Architecture | null>(null);
	/** The canvas state and file names of the last successful save, adopted into the next baseline. */
	const savedFilesRef = useRef<{ readonly state: Architecture; readonly files: ReadonlySet<string> } | null>(null);
	const [directoryPick,setDirectoryPick] = useState<{architectureId:string;sourceRevision:string;typeName:string;selector:string;version:string}>();
	const hostGraphRef = useRef<HostGraphSnapshot | null>(null);
	/** Resolves the top-bar rename once the host answers (`architectureRenamed`). */
	const renameReplyRef = useRef<((failure: string | undefined) => void) | null>(null);
	const sourceValuesRef = useRef<ReturnType<typeof parseResourceValues>>(undefined);
	// The last file read of the shown architecture. Unlike sourceValuesRef it survives a refresh, so the
	// next read can tell which attributes and variables were deleted in a code editor.
	const lastFileValuesRef = useRef<{ readonly architectureId: string; readonly values: NonNullable<ReturnType<typeof parseResourceValues>> } | null>(null);
	const [sourceValues, setSourceValues] = useState<readonly FileResourceValues[] | undefined>(undefined);
	const [sourceMeta, setSourceMeta] = useState<{ readonly variables?: readonly FileVariable[]; readonly outputs?: readonly FileOutput[]; readonly variableFiles?: readonly FileVariableSource[] }>({});
	const [hasSourceById, setHasSourceById] = useState<Readonly<Record<string, boolean>>>({});
	const [hostNotice, setHostNotice] = useState<HostNotice | null>(null);
	const [liveProjection, setLiveProjection] = useState<LiveProjectionState>(() => initialLiveProjectionState());
	const liveProjectionRef = useRef<LiveProjectionState>(liveProjection);
	const liveFileValues = useRef<ReturnType<typeof parseResourceValues>>(undefined);
	const nativeProjectionBase = useRef<Architecture | null>(null);
	/** What the last refresh gave a place to, before its values said how many copies it makes. */
	const justPlaced = useRef<ReadonlySet<string>>(new Set());
	liveProjectionRef.current = liveProjection;
	const [foundConflicts, setPendingConflicts] = useState<readonly SourceFieldConflict[]>([]);
	const pendingConflictsRef = useRef<readonly SourceFieldConflict[]>([]);
	const lastSaved = useRef<Architecture>(undefined);
	const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
	const [liveSchemas, setLiveSchemas] = useState<LiveSchemaMap>({});
	const liveSchemasRef = useRef<LiveSchemaMap>(liveSchemas);
	liveSchemasRef.current = liveSchemas;
	const [schemaPreviews, setSchemaPreviews] = useState<Record<string, SchemaPreview | null>>({});
	const requestedSchemasRef = useRef<Set<string>>(new Set());
	const [hostCloudRegions, setHostCloudRegions] = useState<Partial<Record<'azure' | 'aws' | 'google', HostCloudRegionsPayload>>>({});
	const [offlineRegions, setOfflineRegions] = useState<typeof hostCloudRegions>({});
	const cloudRegions = useMemo(() => ({ ...offlineRegions, ...hostCloudRegions }), [offlineRegions, hostCloudRegions]);
	const [azureVmSizesByLocation, setAzureVmSizesByLocation] = useState<Record<string, { loading: boolean; data: HostAzureVmSizesPayload | null }>>({});
	const [costBadges, setCostBadges] = useState<HostCostBadges | null>(null);
	const [guided, setGuided] = useState<Preview | null>(null);
	const [agentMarks, setAgentMarks] = useState<readonly HostCanvasAgentMark[]>([]);
	const [knownPlayers, setAgentPlayers] = useState<readonly HostCanvasAgentPlayer[]>([]);
	/** What an agent drew. Only the canvas knows, so it counts until the agent goes on to a block (`since`). */
	const [agentDrew, setAgentDrew] = useState<Readonly<Record<string, { readonly at: readonly string[]; readonly since: string }>>>({});
	const agentPlayers = useMemo(() => knownPlayers.map(player => { const drew = agentDrew[player.agent]; return drew?.since === player.at.join() ? { ...player, at: drew.at } : player; }), [knownPlayers, agentDrew]);
	const [agentEdits, setAgentEdits] = useState<readonly AgentEdit[]>([]);
	const agentCall = useRef<(call: AgentCanvasCall & { readonly requestId: string }, waited?: number) => void>(undefined);
	const [canvasComments, setCanvasComments] = useState<HostCanvasComments | null>(null); const canvasCommentsRef = useRef(canvasComments); canvasCommentsRef.current = canvasComments;
	const [commentId, setCommentId] = useState(''); const [asking, setAsking] = useState<CanvasAsking>(); const [answered, setAnswered] = useState<CanvasAnswered>(); const askingRef = useRef(asking); askingRef.current = asking; const askCount = useRef(0);
	const openComments = useCallback((id: string) => { setDocId(''); setCommentId(id); }, []);
	/** A pin opens the comments of its element here; a comment on something that is gone opens in AI Studio. */
	const openCanvasComment = useCallback((id: string) => {
		const target = canvasCommentsRef.current?.items.find(item => item.id === id)?.target; const design = architectureRef.current; const element = target && [...design.resources, ...design.items].find(item => commentTarget(design, item.id) === target);
		if (element) { openComments(element.id); } else { hostBridge.post({ type: 'canvasComment', action: 'open', id }); }
	}, [hostBridge, openComments]);
	const [azureVmPricesByLocation, setAzureVmPricesByLocation] = useState<Record<string, { loading: boolean; data: HostAzureVmPricesPayload | null }>>({});
	const [costByAddress, setCostByAddress] = useState<ReadonlyMap<string, string>>(() => new Map());
	const [azureAksVersionsByLocation, setAzureAksVersionsByLocation] = useState<Record<string, { loading: boolean; data: HostAzureAksVersionsPayload | null }>>({});
	const [azureDiskSkusByLocation, setAzureDiskSkusByLocation] = useState<Record<string, { loading: boolean; data: HostAzureDiskSkusPayload | null }>>({});
	const [azureVmImagesByLocation, setAzureVmImagesByLocation] = useState<Record<string, { loading: boolean; data: HostAzureVmImagesPayload | null }>>({});
	const [awsInstanceTypesByRegion, setAwsInstanceTypesByRegion] = useState<Record<string, { loading: boolean; data: HostAwsInstanceTypesPayload | null }>>({});
	const [awsEksVersionsByRegion, setAwsEksVersionsByRegion] = useState<Record<string, { loading: boolean; data: HostAwsEksVersionsPayload | null }>>({});
	const [gcpMachineTypesByLocation, setGcpMachineTypesByLocation] = useState<Record<string, { loading: boolean; data: HostGcpMachineTypesPayload | null }>>({});
	const [gcpGkeVersionsByLocation, setGcpGkeVersionsByLocation] = useState<Record<string, { loading: boolean; data: HostGcpGkeVersionsPayload | null }>>({});
	const [azurePostgresSkusByLocation, setAzurePostgresSkusByLocation] = useState<Record<string, { loading: boolean; data: HostAzurePostgresSkusPayload | null }>>({});
	const [awsRdsOfferingsByKey, setAwsRdsOfferingsByKey] = useState<Record<string, { loading: boolean; data: HostAwsRdsOfferingsPayload | null }>>({});
	const [gcpSqlTiersByLocation, setGcpSqlTiersByLocation] = useState<Record<string, { loading: boolean; data: HostGcpSqlTiersPayload | null }>>({});
	const [azureStorageSkusByLocation, setAzureStorageSkusByLocation] = useState<Record<string, { loading: boolean; data: HostAzureStorageSkusPayload | null }>>({});
	const [awsAzsByRegion, setAwsAzsByRegion] = useState<Record<string, { loading: boolean; data: HostAwsAvailabilityZonesPayload | null }>>({});
	const [gcpZonesByLocation, setGcpZonesByLocation] = useState<Record<string, { loading: boolean; data: HostGcpZonesPayload | null }>>({});
	const [azureResourceGroupsState, setAzureResourceGroupsState] = useState<{ loading: boolean; data: HostAzureResourceGroupsPayload | null }>({ loading: false, data: null });
	const [azureExistingByType, setAzureExistingByType] = useState<Record<string, { loading: boolean; data: AzureExistingResourcesPayload | null }>>({});
	const [awsVpcsByRegion, setAwsVpcsByRegion] = useState<Record<string, { loading: boolean; data: HostAwsVpcsPayload | null }>>({});
	const [gcpNetworksState, setGcpNetworksState] = useState<{ loading: boolean; data: HostGcpNetworksPayload | null }>({ loading: false, data: null });
	const offeringPendingRef = useRef<Map<string, number>>(new Map());
	const markOfferingRequested = useCallback((key: string) => {
		offeringPendingRef.current.set(key, (offeringPendingRef.current.get(key) ?? 0) + 1);
	}, []);
	const acceptOfferingResponse = useCallback((key: string): boolean => {
		const remaining = (offeringPendingRef.current.get(key) ?? 0) - 1;
		if (remaining < 0) { return false; }
		if (remaining === 0) {
			offeringPendingRef.current.delete(key);
			return true;
		}
		offeringPendingRef.current.set(key, remaining);
		return false;
	}, []);
	const requestAzureVmSizes = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		markOfferingRequested(`azureVmSizes:${normalized}`);
		setAzureVmSizesByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureVmSizes', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAzureVmPrices = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		setAzureVmPricesByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureVmPrices', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge]);
	const requestAzureAksVersions = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		markOfferingRequested(`azureAksVersions:${normalized}`);
		setAzureAksVersionsByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureAksVersions', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAzureDiskSkus = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		markOfferingRequested(`azureDiskSkus:${normalized}`);
		setAzureDiskSkusByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureDiskSkus', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAzureVmImages = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		markOfferingRequested(`azureVmImages:${normalized}`);
		setAzureVmImagesByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureVmImages', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAwsInstanceTypes = useCallback((region: string, refresh = false) => {
		const normalized = region.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`awsInstanceTypes:${normalized}`);
		setAwsInstanceTypesByRegion(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAwsInstanceTypes', region: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAwsEksVersions = useCallback((region: string, refresh = false) => {
		const normalized = region.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`awsEksVersions:${normalized}`);
		setAwsEksVersionsByRegion(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAwsEksVersions', region: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestGcpMachineTypes = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 40 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`gcpMachineTypes:${normalized}`);
		setGcpMachineTypesByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestGcpMachineTypes', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestGcpGkeVersions = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 40 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`gcpGkeVersions:${normalized}`);
		setGcpGkeVersionsByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestGcpGkeVersions', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAzurePostgresSkus = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		markOfferingRequested(`azurePostgresSkus:${normalized}`);
		setAzurePostgresSkusByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzurePostgresSkus', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAwsRdsOfferings = useCallback((region: string, engine: string, refresh = false) => {
		const normalizedRegion = region.trim().toLowerCase();
		const normalizedEngine = engine.trim().toLowerCase();
		if (!hostBridge.isHosted || normalizedRegion.length < 4 || normalizedRegion.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalizedRegion) || !normalizedRegion.includes('-') || normalizedRegion.includes('--')) { return; }
		const key = `${normalizedRegion}|${normalizedEngine}`;
		markOfferingRequested(`awsRdsOfferings:${key}`);
		setAwsRdsOfferingsByKey(prev => ({ ...prev, [key]: { loading: true, data: prev[key]?.data ?? null } }));
		hostBridge.post({ type: 'requestAwsRdsOfferings', region: normalizedRegion, engine: normalizedEngine, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestGcpSqlTiers = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 40 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`gcpSqlTiers:${normalized}`);
		setGcpSqlTiersByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestGcpSqlTiers', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAzureStorageSkus = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!hostBridge.isHosted || !/^[a-z0-9]{2,40}$/.test(normalized)) { return; }
		markOfferingRequested(`azureStorageSkus:${normalized}`);
		setAzureStorageSkusByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureStorageSkus', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAwsAvailabilityZones = useCallback((region: string, refresh = false) => {
		const normalized = region.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`awsAvailabilityZones:${normalized}`);
		setAwsAzsByRegion(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAwsAvailabilityZones', region: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestGcpZones = useCallback((location: string, refresh = false) => {
		const normalized = location.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 40 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`gcpZones:${normalized}`);
		setGcpZonesByLocation(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestGcpZones', location: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAzureResourceGroups = useCallback((refresh = false) => {
		if (!hostBridge.isHosted) { return; }
		markOfferingRequested('azureResourceGroups');
		setAzureResourceGroupsState(prev => ({ loading: true, data: prev.data }));
		hostBridge.post({ type: 'requestAzureResourceGroups', ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const loadCloudList = useCallback((provider: CloudName, region?: string, refresh = false) => {
		// The rows show the same icons as the canvas.
		void loadCatalogue(provider === 'google' ? 'gcp' : provider).catch(() => undefined);
		const key = cloudListKey(provider, region);
		setCloudLists(current => ({ ...current, [key]: { ...(refresh ? {} : current[key]), loading: true } }));
		hostBridge.post({ type: 'requestCloudResources', provider, ...(region ? { region } : {}), ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge]);
	const openCloudImport = useCallback((start?: CloudName) => {
		// Asked again each time: something may have been imported, linked or removed since.
		setCloudLists({});
		setCloudImport(current => ({ open: true, start, turn: (current?.turn ?? 0) + 1 }));
	}, []);
	const requestAzureExistingResources = useCallback((armType: string, refresh = false) => {
		if (!hostBridge.isHosted || !knownArmType(armType)) { return; }
		markOfferingRequested(`azureExisting:${armType}`);
		setAzureExistingByType(prev => ({ ...prev, [armType]: { loading: true, data: prev[armType]?.data ?? null } }));
		hostBridge.post({ type: 'requestAzureExistingResources', resourceType: armType, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestAwsVpcs = useCallback((region: string, refresh = false) => {
		const normalized = region.trim().toLowerCase();
		if (!hostBridge.isHosted || normalized.length < 4 || normalized.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(normalized) || !normalized.includes('-') || normalized.includes('--')) { return; }
		markOfferingRequested(`awsVpcs:${normalized}`);
		setAwsVpcsByRegion(prev => ({ ...prev, [normalized]: { loading: true, data: prev[normalized]?.data ?? null } }));
		hostBridge.post({ type: 'requestAwsVpcs', region: normalized, ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const requestGcpNetworks = useCallback((refresh = false) => {
		if (!hostBridge.isHosted) { return; }
		markOfferingRequested('gcpNetworks');
		setGcpNetworksState(prev => ({ loading: true, data: prev.data }));
		hostBridge.post({ type: 'requestGcpNetworks', ...(refresh ? { refresh: true } : {}) });
	}, [hostBridge, markOfferingRequested]);
	const [dependencyReport, setDependencyReport] = useState<HostDependencyReport | null>(null);
	const [exportAuditReport, setExportAuditReport] = useState<HostExportAuditReport | null>(null);
	const [offlineMirrorReadiness, setOfflineMirrorReadiness] = useState<HostOfflineMirrorReadiness | null>(null);
	const [engineInitReport, setEngineInitReport] = useState<HostEngineInitOfflineReport | null>(null);
	const [moduleInspections, setModuleInspections] = useState<Record<string, { loading: boolean; inspection: HostModuleInspection | null; error?: string }>>({});
	const [validationRun, setValidationRun] = useState<HostValidationRun | null>(null);
	const [detectedEngines, setDetectedEngines] = useState<readonly HostDetectedEngine[]>([]);
	const [engineReport, setEngineReport] = useState<HostEngineValidateReport | null>(null);
	const [enginePlanReport, setEnginePlanReport] = useState<HostEnginePlanReport | null>(null);
	const [deployment, setDeployment] = useState<HostDeploymentView | null>(null);
	const [cloudDrift, setCloudDrift] = useState<CloudDriftView>();
	/** The last answer about the cloud, which stays in view while the next one is on its way. */
	const [checkedDrift, setCheckedDrift] = useState<CloudDriftView>();
	const [enginePlanAt, setEnginePlanAt] = useState<number>();
	const [deploymentOpen, setDeploymentOpen] = useState(false);
	/** The Deployment Centre takes the whole workspace; the library and inspector come back with Design. */
	const centreShown = deploymentOpen && !!deployment;
	const [validating, setValidating] = useState(false);
	const [planning, setPlanning] = useState(false);
	const [initializingOffline, setInitializingOffline] = useState(false);
	const [initializingProviders, setInitializingProviders] = useState(false);
	const [deployVarFiles, setDeployVarFiles] = useState<readonly string[]>([]);
	const [deployAutoVarFiles, setDeployAutoVarFiles] = useState<readonly string[]>([]);
	const [selectedVarFile, setSelectedVarFile] = useState<string | undefined>(undefined);
	const [deployEnvironment, setDeployEnvironment] = useState<string | undefined>(undefined);
	const [deployTargetSummary, setDeployTargetSummary] = useState<HostDeployTargetSummary | undefined>(undefined);
	const [deployStateSummary, setDeployStateSummary] = useState<HostDeployStateSummary | undefined>(undefined);
	const [isLinkedRepository, setIsLinkedRepository] = useState(false);
	const [saveDialogOpen, setSaveDialogOpen] = useState(false);
	const [saveFileName, setSaveFileName] = useState('cloudforge-studio.tf');
	const [saveContents, setSaveContents] = useState('');
	const [savePreview, setSavePreview] = useState<HostDraftSavePreview | null>(null);
	const [saveError, setSaveError] = useState<HostDraftSaveError | null>(null);
	const [saving, setSaving] = useState(false);
	const filePulseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const [filePulse, setFilePulse] = useState(false);
	useEffect(() => () => {
		if (filePulseTimer.current !== undefined) {
			clearTimeout(filePulseTimer.current);
		}
	}, []);
	const [saveAllOpen, setSaveAllOpen] = useState(false);
	const autoSaveMode = useRef('off');
	const autoSaveDelay = useRef(1000);
	const deferredAutoSaves = useRef(new Map<string, AutoSaveRequest>());
	const autoSaveDue = useRef(false);
	const saveAgain = useRef<{ scope: string | undefined; state: Architecture } | undefined>(undefined);
	const keyboardSaveRef = useRef<() => void>(() => undefined);
	const reportedDirtyRef = useRef(false);
	const [saveAllFiles, setSaveAllFiles] = useState<readonly string[]>([]);
	const [saveAllDeferredFiles, setSaveAllDeferredFiles] = useState<readonly string[]>([]);
	const saveAllDeferredRef = useRef<readonly string[]>([]);
	// What the root module declares besides resources; unknown until the files are read for this revision.
	const [scaffoldInventory, setScaffoldInventory] = useState<ScaffoldInventory | undefined>(undefined);
	const [addProjectFiles, setAddProjectFiles] = useState(true);
	// Organise files: move blocks of a large file into files by purpose (Rust previewBlockMoves).
	/** Kept while it is closed, because reading the cloud goes on. */
	const [cloudImport, setCloudImport] = useState<{ readonly open: boolean; readonly start?: CloudName; readonly turn: number }>();
	const [cloudLists, setCloudLists] = useState<Readonly<Record<string, { readonly loading: boolean; readonly data?: CloudInventory }>>>({});
	const [organiseOpen, setOrganiseOpen] = useState(false);
	const [organiseImportFile, setOrganiseImportFile] = useState<string>();
	const openOrganiseRef = useRef<(fileName?: string) => void>(() => undefined);
	const [organisePreview, setOrganisePreview] = useState<HostSaveAllPreview | null>(null);
	const [organiseError, setOrganiseError] = useState<HostDraftSaveError | null>(null);
	const [organiseBusy, setOrganiseBusy] = useState(false);
	const movingRef = useRef(false);
	// Save All is showing unsaved edits recovered from an earlier session, not the canvas's own edits.
	const recoveringRef = useRef<readonly SaveAllBatchEntry[] | undefined>(undefined);
	const backupSentRef = useRef('');
	const [adviceDismissed, setAdviceDismissed] = useState(false);
	const [saveAllPreview, setSaveAllPreview] = useState<HostSaveAllPreview | null>(null);
	const [saveAllError, setSaveAllError] = useState<HostDraftSaveError | null>(null);
	const [focusMode, setFocusMode] = useState(false);
	type AutoSaveRequest = { architecture?: Architecture; fileName: string; resourceId?: string; scopeKey?: string; variableFile?: boolean };
	const [autoCodeSave, setAutoCodeSave] = useState<AutoSaveQueueState<AutoSaveRequest>>(createAutoSaveQueueState<AutoSaveRequest>);
	const autoCodeSaveRef = useRef(autoCodeSave);
	const updateAutoCodeSave = useCallback((next: AutoSaveQueueState<AutoSaveRequest>) => {
		autoCodeSaveRef.current = next;
		setAutoCodeSave(next);
	}, []);
	const [autoSaveOutcome, setAutoSaveOutcome] = useState<AutoSaveOutcome & { readonly scopeKey?: string; readonly blocker?: Diagnostic }>();
	const autoSavePreviewArchitecture = useRef<Architecture | undefined>(undefined);
	/** Files whose live save leaves deletions out, for the person to review. */
	const autoSaveRemovals = useRef(new Set<string>());
	const autoSaveRetries = useRef(0);
	const saveHoldReported = useRef(false);
	const reportSaveHoldRef = useRef(() => undefined);
	reportSaveHoldRef.current = () => {
		if (!hostBridge.isHosted) {
			return;
		}
		// Preview, apply, and the wait for the new revision all count. A finished idle queue does not.
		const active = saving || autoCodeSaveRef.current.phase !== 'idle';
		if (active === saveHoldReported.current) {
			return;
		}
		saveHoldReported.current = active;
		hostBridge.post({ type: 'saveActivity', active });
	};
	useEffect(() => { reportSaveHoldRef.current(); });
	// The Timeline mirrors the step list and pins, so they are one click away with the History tab closed.
	const sessionPinsRef = useRef<readonly SessionPin[]>([]);
	sessionPinsRef.current = sessionPins;
	useEffect(() => {
		if (!hostBridge.isHosted || !hostSnapshot) { return; }
		const timer = setTimeout(() => hostBridge.post({
			type: 'sessionSteps',
			steps: sessionStepRows(history).slice(0, 120).map(row => ({ index: row.index, label: row.label, at: row.at, state: row.state })),
			pins: sessionPins.map(pin => ({ id: pin.id, label: pin.label, at: pin.at })),
		}), 250);
		return () => clearTimeout(timer);
	}, [hostBridge, hostSnapshot, history, sessionPins]);
	const autoSaveScopeKey = (snap: Pick<HostGraphSnapshot, 'workspaceId' | 'architectureId'> | null | undefined) => snap ? `${snap.workspaceId}|${snap.architectureId}` : undefined;
	const architectureRef = useRef(history.present);
	architectureRef.current = history.present;
	// The host hears which project pages are on this canvas, and gets what is written on them here.
	const pagePaths = useMemo(() => linkedFiles(history.present).join('\n'), [history.present]);
	useEffect(() => { if (hostBridge.isHosted && assistantScope) { hostBridge.post({ type: 'canvasPages', paths: pagePaths ? pagePaths.split('\n').slice(0, 1000) : [] }); } }, [hostBridge, assistantScope, pagePaths]);
	useEffect(() => {
		if (!hostBridge.isHosted || !projectPages.differs(history.present)) { return; }
		// It comes with the page editor, which is only loaded once somebody writes.
		void import('./documents/keepSource.ts').then(({ keepSource }) => { const { send, show } = projectPages.written(architectureRef.current, keepSource); send.forEach(message => hostBridge.post(message)); if (show.length) { dispatch({ type: 'pageText', pages: show }); } });
	}, [hostBridge, history.present, projectPages]);
	/** The canvas a save-all preview was built from, so a no-op result can clear that canvas only. */
	const draftCheckedRef = useRef<Architecture | null>(null);
	const directSaveFiles = useRef<readonly string[] | undefined>(undefined);
	const saveAllCheckedRef = useRef<Architecture | null>(null);
	const hostArchitectureIdRef = useRef<string | null>(null);
	useEffect(() => {
		if (!notice || noticePinned) { return undefined; }
		const timer = setTimeout(() => setNotice(null), 5000);
		return () => clearTimeout(timer);
	}, [notice, noticePinned]);
	const [flow, setFlow] = useState<ReactFlowInstance<CanvasNode, DesignEdgeType>>();
	const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
	const viewport = useRef<Partial<Record<DesignMode, Viewport>>>({});
	// The latest view-state send that has not gone out yet (see the view-state effect).
	const pendingViewStateRef = useRef<(() => void) | null>(null);
	const sendViewStateRef = useRef<(() => void) | undefined>(undefined);
	const viewMovedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const flushViewStateNowRef = useRef(false);
	const variablesButton = useRef<HTMLButtonElement>(null);
	const architecture = history.present;
	useEffect(() => {
		if (!pendingFocusId || !flow) { return; }
		const wanted = pendingFocusId.trim();
		const target = architecture.resources.find(item => item.id === wanted || resourceIdentity(item) === wanted || resourceIdentity(item).toLowerCase() === wanted.toLowerCase());
		if (!target) { return; }
		setPendingFocusId(null);
		setSelectedId(target.id);
		setAddedPulse({ ids: [target.id], token: ++pulseSeq.current });
		const duration = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 220;
		requestAnimationFrame(() => requestAnimationFrame(() => {
			void flow.fitView({ nodes: [{ id: target.id }], padding: 0.45, maxZoom: 1.15, duration });
		}));
	}, [pendingFocusId, flow, architecture.resources, mode, setSelectedId]);
	const pendingConflicts = useMemo(() => openConflicts(foundConflicts, architecture), [foundConflicts, architecture]);
	pendingConflictsRef.current = pendingConflicts;
	/** Looks for conflicts between a refresh and the canvas, and returns the base to rebase the canvas with. */
	const noteConflicts = (base: Architecture, incoming: Architecture, sourceRevision?: string, rekey?: ReadonlyMap<string, string>): Architecture => {
		const next = refreshConflicts(pendingConflictsRef.current, architectureRef.current, base, incoming, sourceRevision, rekey);
		pendingConflictsRef.current = next.conflicts;
		setPendingConflicts(next.conflicts);
		if (!next.conflicts.length) { setConflictDialogOpen(false); }
		return next.base;
	};
	// Return a resolved disagreement to review only on Undo of that exact resolution.
	const resolvedAt = useRef(new WeakMap<Architecture, readonly SourceFieldConflict[]>());
	useEffect(() => {
		const restored = resolvedAt.current.get(architecture);
		if (!restored?.length || !history.future.length) { return; }
		setPendingConflicts(current => [...current, ...restored.filter(item => !current.some(other => other.id === item.id))]);
	}, [architecture, history.future.length]);
	// The saved view that is open. Only the canvas, the document and pictures follow it: checks, files and deployment always use the whole design.
	const [viewId, setViewId] = useState('');
	const activeView = architecture.views?.find(view => view.id === viewId);
	const shownDesign = useMemo(() => architectureInView(architecture, activeView), [architecture, activeView]);
	const exported = useMemo(() => activeView ? { ...shownDesign, name: architecture.name + ' ' + activeView.name } : architecture, [architecture, shownDesign, activeView]);
	const openView = useCallback((id: string) => { setViewId(id); requestAnimationFrame(() => requestAnimationFrame(() => { void flow?.fitView({ padding: 0.18, maxZoom: 1.2 }); })); }, [flow]);
	// Unified block-add feedback across every add path (library, Quick add, drag & drop, + handles, paste, templates, agents):
	// one calm animation + 2 s outline, one plain-word message with Undo, and pan only when the block landed out of view.
	const prevAddedState = useRef<{ arch: Architecture; past: number; future: number; archId: string; drawing: boolean }>({
		arch: architecture, past: history.past.length, future: history.future.length, archId: hostSnapshot?.architectureId ?? '', drawing,
	});
	useEffect(() => {
		const prev = prevAddedState.current;
		const archId = hostSnapshot?.architectureId ?? '';
		prevAddedState.current = { arch: architecture, past: history.past.length, future: history.future.length, archId, drawing };
		const actor = pendingAddActorRef.current;
		pendingAddActorRef.current = undefined;
		const op = lastHistoryOpRef.current;
		lastHistoryOpRef.current = '';
		if (prev.arch === architecture || prev.archId !== archId || prev.drawing !== drawing) { return; }
		// Never treat Undo, Redo or history jumps as a fresh add.
		if (op === 'undo' || op === 'redo' || op === 'jumpTo' || op === 'reset' || history.past.length < prev.past) { return; }
		const added = detectAddedIds(prev.arch, architecture);
		if (!added.length) { return; }
		setAddedPulse({ ids: added, token: ++pulseSeq.current });
		const summary = addedSummary(architecture, added, actor);
		if (summary) { setMessage(summary, { tone: 'added', canUndo: history.past.length > prev.past }); }
		if (modeRef.current === 'visual') {
			const ids = new Set(added);
			requestAnimationFrame(() => requestAnimationFrame(() => showPart(flow, architecture, ids)));
		}
	}, [architecture, history.past.length, history.future.length, hostSnapshot?.architectureId, drawing, flow, setMessage]);
	const knownElements = useRef<ReadonlySet<string>>(new Set());
	useLayoutEffect(() => {
		const known = knownElements.current; const ids = canvasElements(architecture).map(item => item.id); knownElements.current = new Set(ids);
		if (!activeView) { return; }
		// What is added while a view is open belongs in it. A refresh that only gives elements new ids adds nothing.
		const added = ids.length > known.size ? ids.filter(id => !known.has(id) && !activeView.shown.includes(id)) : [];
		if (added.length) { dispatch({ type: 'rebase', architecture: { ...architecture, views: withView(architecture.views ?? [], { ...activeView, shown: [...activeView.shown, ...added] }) } }); return; }
		// An issue, a search result or a link can point at something the view leaves out: show it all rather than nothing.
		const visible = new Set(canvasElements(shownDesign).map(item => item.id)); const hidden = (id: string) => !visible.has(id) && knownElements.current.has(id);
		if (selectedId && hidden(selectedId)) { openView(''); } else if (selectedIds.some(hidden)) { setSelectedIds(selectedIds.filter(id => !hidden(id))); }
	}, [architecture, activeView, shownDesign, selectedId, selectedIds, openView]);
	const postSketchSave = useCallback((close = false, file?: 'save' | 'as') => {
		const state = sketchSaveRef.current;
		const open = sketchRef.current;
		if (!open) { return; }
		if (state.inFlight && !close && !file) { state.again = true; return; }
		state.inFlight = true;
		state.saved = architectureRef.current;
		setSketchSaving(true);
		hostBridge.post({ type: 'sketchSave', architecture: file || open.file ? portableSketch(architectureRef.current).architecture : architectureRef.current, key: open.key, ...(open.id ? { sketchId: open.id } : open.name !== NEW_SKETCH_NAME ? { name: open.name } : {}), ...(!open.id && !open.draft ? { keep: true } : {}), ...(file ? { file } : {}), ...(close ? { close: true } : {}) });
	}, [hostBridge]);
	// An open sketch is backed up on this computer about a second after each change.
	useEffect(() => {
		if (hostSnapshot || !startContext || !drawing || !sketch || !hostBridge.isHosted) { return; }
		if (architecture === sketchSaveRef.current.saved || (!sketch.id && !hasStartCanvasContent(architecture))) { return; }
		const timer = setTimeout(() => postSketchSave(), SKETCH_SAVE_DELAY_MS);
		return () => clearTimeout(timer);
	}, [architecture, drawing, hostSnapshot, startContext, sketch, hostBridge, postSketchSave]);
	// A bundle imported through Add Architecture: lay its canvas over the graph once it has loaded.
	const pendingBundleLayout = useRef<Architecture | null>(null);
	const [pendingLayoutTick, setPendingLayoutTick] = useState(0);
	useEffect(() => {
		const bundled = pendingBundleLayout.current;
		if (!bundled || !history.present.resources.length) {
			return;
		}
		pendingBundleLayout.current = null;
		const result = applyBundleLayout(history.present, bundled);
		dispatch({ type: 'applyContent', architecture: result.architecture });
		setMessage('Restored the bundle layout: ' + result.matched + ' resources placed, ' + result.drawings + ' drawings, ' + result.connectors + ' connectors' + (result.unmatched ? '; ' + result.unmatched + ' could not be matched to the Terraform' : '') + '.');
		fitArchitecture(flow, result.architecture);
	}, [history.present, pendingLayoutTick, flow]);
	// Templates added to (or created as) this architecture: lay each template's layout over the resources it
	// added once the graph has them. A layout that never finds all of them is applied to those it found after
	// TEMPLATE_LAYOUT_WAIT_MS, and dropped when another architecture opens.
	const pendingTemplateLayouts = useRef<PendingTemplateLayout[]>([]);
	useEffect(() => {
		const queue = pendingTemplateLayouts.current;
		if (!queue.length) {
			return;
		}
		const architectureId = hostGraphRef.current?.architectureId;
		const present = new Set(history.present.resources.map(resourceIdentity));
		const keep: PendingTemplateLayout[] = [];
		let next = history.present;
		const added = new Set<string>();
		const notes: string[] = [];
		for (const pending of queue) {
			if (pending.architectureId !== architectureId) {
				continue;
			}
			const wanted = templateLayoutAddresses(pending.layout, pending.remaps);
			const found = wanted.filter(address => present.has(address)).length;
			const waited = Date.now() - pending.since > TEMPLATE_LAYOUT_WAIT_MS;
			if (found < wanted.length && !(waited && found > 0)) {
				if (!waited) {
					keep.push(pending);
				}
				continue;
			}
			const result = applyTemplateLayout(next, pending.layout, { remaps: pending.remaps, placement: pending.placement });
			next = result.architecture;
			for (const address of wanted) { added.add(address); }
			notes.push('Placed ' + pending.templateName + ': ' + result.placed + ' resource' + (result.placed === 1 ? '' : 's') + (result.missing.length ? ', ' + result.missing.length + ' left where the graph put them' : '') + '.');
		}
		pendingTemplateLayouts.current = keep;
		if (next !== history.present) {
			flushViewStateNowRef.current = true;
			laidByTemplate.current = added;
			dispatch({ type: 'applyContent', architecture: next });
			setMessage(notes.join(' '));
			// A new architecture is shown whole. In one that was there already, the view only moves to show what was added.
			const drawnBefore = new Set(history.present.items.map(item => item.id));
			const ids = new Set([...next.resources.filter(resource => added.has(resourceIdentity(resource))).map(resource => resource.id), ...next.items.filter(item => !drawnBefore.has(item.id)).map(item => item.id)]);
			if (next.resources.every(resource => ids.has(resource.id)) && !drawnBefore.size) { fitArchitecture(flow, next); }
			else { showPart(flow, next, ids); }
		}
		if (keep.length) {
			const timer = setTimeout(() => setPendingLayoutTick(tick => tick + 1), TEMPLATE_LAYOUT_WAIT_MS + 50);
			return () => clearTimeout(timer);
		}
		return undefined;
	}, [history.present, pendingLayoutTick, flow]);
	// A template's layout has one place per block, and the number of copies comes with the values, a moment after the
	// blocks. While nobody has arranged the canvas, the copies get their room by themselves. Otherwise a person asks for it.
	const copiesArrived = useRef(false);
	/** Addresses a template brought to this canvas, until their values have come. */
	const laidByTemplate = useRef<ReadonlySet<string>>(new Set());
	useEffect(() => {
		if (!copiesArrived.current) { return; }
		copiesArrived.current = false;
		const present = history.present; const added = new Set(present.resources.filter(resource => laidByTemplate.current.has(resourceIdentity(resource))).map(resource => resource.id));
		laidByTemplate.current = new Set();
		const next = present.layoutOrigin === 'template' ? makeRoomForDrawnCopies(present) : added.size ? makeRoomForDrawnCopies(present, added) : present;
		if (next !== present) { flushViewStateNowRef.current = true; dispatch({ type: 'applyContent', architecture: next, label: 'Made room for copies' }); }
	}, [history.present]);
	// Pasted Terraform: select what was added and bring it into view once the graph has it.
	const pendingAdded = useRef<{ readonly architectureId: string; readonly addresses: ReadonlySet<string>; readonly since: number } | null>(null);
	useEffect(() => {
		const added = pendingAdded.current; if (!added) { return; }
		if (added.architectureId !== hostGraphRef.current?.architectureId || Date.now() - added.since > TEMPLATE_LAYOUT_WAIT_MS) { pendingAdded.current = null; return; }
		const ids = history.present.resources.filter(resource => added.addresses.has(resourceIdentity(resource))).map(resource => resource.id); if (!ids.length) { return; }
		pendingAdded.current = null; setSelectedIds(ids);
		showPart(flow, history.present, new Set(ids));
	}, [history.present, pendingLayoutTick, flow]);
	// Provider definitions are metadata. Loading them never enters semantic project history.
	const providerMetadataRevision = useSyncExternalStore(subscribeCatalog, catalogRevision);
	const catalogueTypes = [...new Set(architecture.resources.filter(resource => resource.kind !== 'module').map(resource => (resource.blockKind === 'data' ? 'data.' : '') + resourceDefinition(resource).type))].sort().join(',');
	useEffect(() => { void ensureTypes(catalogueTypes.split(',').filter(Boolean)); }, [catalogueTypes]);
	useEffect(() => {
		const graph = hostGraphRef.current, base = hostBaselineRef.current, values = sourceValuesRef.current;
		if (!graph || !base || !values || values.sourceRevision !== graph.sourceRevision) { return; }
		const hydrated = hydrateResourceValues(base, graph, values.resources, values.variables, undefined, undefined, liveSchemas);
		if (hydrated !== base) { dispatch({ type: 'rebase', architecture: hydrated, base }); setHostBaseline(hydrated); hostBaselineRef.current = hydrated; }
	}, [providerMetadataRevision, liveSchemas]);
	// A generated map already knows each type's icon. Writing that path onto the canvas is presentation
	// only and never adds an Undo step. Load other catalogues and the icon index on demand.
	const catalogueIconRevision = useSyncExternalStore(subscribeCatalogueIcons, catalogueIconsSnapshot);
	useEffect(() => {
		const fixed = withCatalogueIcons(history.present);
		if (fixed === history.present) { return; }
		dispatch({ type: 'rebase', architecture: fixed });
		const base = hostBaselineRef.current;
		if (base) { const fixedBase = withCatalogueIcons(base); if (fixedBase !== base) { setHostBaseline(fixedBase); hostBaselineRef.current = fixedBase; } }
	}, [catalogueIconRevision, history.present]);
	const selected = architecture.resources.find(resource => resource.id === selectedId);
	const workspaceResource = architecture.resources.find(resource=>resource.id===workspaceResourceId);
	const openDetails = useCallback((id:string)=>{setSelectedId(id);setWorkspaceResourceId(id);setWorkspaceOpen(true);},[]);
	const selectedItem = architecture.items.find(item => item.id === selectedId);
 const resourceEditing = inspectorOpen && (inspectorCategory === 'variables' || inspectorCategory === 'outputs' || detailTab === 'code' || (!overview && !!selected));
	const studioInputs = useStudioInputs(hostBridge, hostSnapshot, selectedVarFile);
	const hostFindings = useMemo(
		() => hostBridge.isHosted ? projectHostDiagnostics(architecture, hostSnapshot, validationRun, engineReport) : [],
		[hostBridge.isHosted, architecture, hostSnapshot, validationRun, engineReport]
	);
	const findings = useMemo(
		// Until the values in the files are read, every field looks empty.
		() => [...hostFindings, ...(hostSnapshot && !sourceValues ? [] : [
			...architectureDiagnostics(architecture, liveSchemas),
			...inputFindings(architecture, {
				inventory: studioInputs?.inventory, fileVariables: sourceMeta.variables, environmentFile: selectedVarFile,
				// A variable can be declared in a file that did not parse, or in JSON, which Studio does not read.
				declarationsUnknown: !!scaffoldInventory?.unparsed.length || !!hostSnapshot?.nodes.some(item => item.sourceFile?.toLowerCase().endsWith('.json')),
			})])],
		// The checks read provider rules that load after the project opens, so run them again when those arrive.
		[hostFindings, architecture, liveSchemas, providerMetadataRevision, hostSnapshot, sourceValues, studioInputs?.inventory, sourceMeta.variables, selectedVarFile, scaffoldInventory]
	);
	const installedEngines = useMemo(
		() => detectedEngines.filter(item => item.status === 'available').map(item => item.engine),
		[detectedEngines]
	);
	// The Deploy tab's engine choice: a fixed engine runs only when installed; Auto lets the service read the lock file.
	const [engineChoice, setEngineChoiceState] = useState<DeployEngineChoice>('auto');
	const availableEngine = useMemo(() => engineForChoice(engineChoice, installedEngines), [engineChoice, installedEngines]);
	const requestEngine = engineChoice === 'auto' ? undefined : availableEngine;
	const chooseEngine = useCallback((choice: DeployEngineChoice) => {
		setEngineChoiceState(choice);
		hostBridge.post({ type: 'setEngineChoice', choice });
	}, [hostBridge]);

	useEffect(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		const unsubscribe = hostBridge.subscribe(incoming => {
			try {
			switch (incoming.type) {
				case 'graph': {
					const refresh = openGraphRefresh(hostArchitectureIdRef.current ?? undefined, incoming.graph.architectureId);
					if (filePulseTimer.current !== undefined) {
						clearTimeout(filePulseTimer.current);
					}
					if (refresh.rebuild) {
						setFilePulse(false);
					} else {
						setFilePulse(true);
						filePulseTimer.current = setTimeout(() => setFilePulse(false), 2200);
					}
					if (refresh.rebuild) {
						setStartContext(null);
						setSketch(null);
						setSetupOpen(false);
						sourceValuesRef.current = undefined;
						setScaffoldInventory(undefined);
						setSourceValues(undefined);
						setModuleInspections({});
						clearFormAttributes();
						setLiveSchemas({});
						setSchemaPreviews({});
						requestedSchemasRef.current.clear();
						setIdentityReviewAction(undefined);
					}
					const sameArch = hostArchitectureIdRef.current === incoming.graph.architectureId || continuesArchitecture(hostGraphRef.current, incoming.graph);
					if (!sameArch) {
						setWorkspaceOpen(false);
						setWorkspaceResourceId('');
						setSelectedIds([]);
						setDeployment(null);
						setCloudDrift(undefined); setCheckedDrift(undefined);
						setDeploymentOpen(false);
						setHostCloudRegions({});
						setLibraryProvider(incoming.viewState?.libraryProvider);
						setSearch('');
						setModuleProvider(undefined);
						setSourceMeta({});
						const resetQueue = noteAutoSaveScopeChanged(autoCodeSaveRef.current, autoSaveScopeKey(incoming.graph));
						if (resetQueue !== autoCodeSaveRef.current) {
							updateAutoCodeSave(resetQueue);
							setSaving(false);
						}
					} else {
						const from = autoSaveScopeKey(hostGraphRef.current), to = autoSaveScopeKey(incoming.graph)!;
						const moved = noteAutoSaveReconnected(autoCodeSaveRef.current, from, to);
						if (moved !== autoCodeSaveRef.current) {
							updateAutoCodeSave(moved);
							setSaving(false);
						}
						if (liveEditBatch.current?.scopeKey === from) { liveEditBatch.current!.scopeKey = to; }
					}
					hostArchitectureIdRef.current = incoming.graph.architectureId;
					// Project from what the files said last time, not from the canvas: unsaved canvas edits
					// are then rebased onto the refresh instead of being folded into the new baseline.
					const saved = savedFilesRef.current;
					savedFilesRef.current = null;
					lastSaved.current = saved?.state;
					// The service numbers nodes by position, so match resources to the new snapshot by Terraform
					// address and rename Studio ids before anything is compared by id.
					const idMap = sameArch ? snapshotIdMap(incoming.graph.nodes, [architectureRef.current, saved?.state, hostBaselineRef.current], incoming.renamed) : new Map<string, string>();
					const rekey = createRekeyer(idMap);
					const priorBaseline = sameArch && hostBaselineRef.current
						? withUndecided(saved ? adoptSavedFiles(hostBaselineRef.current, saved.state, saved.files) : hostBaselineRef.current, pendingConflictsRef.current)
						: null;
					const previousBaseline = rekey(priorBaseline);
					let projected = projectGraphSnapshotToArchitecture(incoming.graph, {
						previousArchitecture: sameArch ? refreshPrevious(previousBaseline, rekey(architectureRef.current)) : undefined,
						preferSnapshotName: sameArch && !!hostGraphRef.current && hostGraphRef.current.architectureName !== incoming.graph.architectureName,
						viewState: incoming.viewState,
					});
					if (idMap.size) {
						const id = (value: string) => idMap.get(value) ?? value;
						setSelectedIds(current => current.some(item => idMap.has(item)) ? current.map(id) : current);
						setWorkspaceResourceId(current => current && id(current));
					}
					setHostSnapshot(incoming.graph);
					hostGraphRef.current = incoming.graph;
					const standing = new Set(sameArch ? rekey(architectureRef.current)!.resources.map(resource => resource.id) : []);
					justPlaced.current = new Set([...sameArch ? [...justPlaced.current].map(id => idMap.get(id) ?? id) : [], ...[...projected.unplaced].filter(id => !standing.has(id))]);
					let rebaseBase = sameArch ? nativeProjectionBase.current ? withUndecided(nativeProjectionBase.current, pendingConflictsRef.current) : priorBaseline : null;
					nativeProjectionBase.current = null;
					if (rebaseBase) {
						const placed = placeOnCanvas(projected.architecture, rebaseBase, architectureRef.current, projected.unplaced, rekey);
						projected = { ...projected, architecture: placed.architecture };
						rebaseBase = placed.base;
					}
					if (refresh.rebuild) {
						liveFileValues.current = undefined;
						const resetLive = initialLiveProjectionState(incoming.graph.sourceRevision);
						liveProjectionRef.current = resetLive;
						setLiveProjection(resetLive);
						setEnginePlanReport(null);
						setEngineInitReport(null);
					} else if (liveProjectionRef.current.diskSourceRevision !== incoming.graph.sourceRevision) {
						const nextLive = { ...liveProjectionRef.current, diskSourceRevision: incoming.graph.sourceRevision };
						liveProjectionRef.current = nextLive;
						setLiveProjection(nextLive);
					}
					setHasSourceById(projected.hasSourceById);
					setHostNotice(incoming.notice ?? null);
					setSaveFileName(defaultTargetTfFile(projected.architecture, incoming.viewState?.selectedId ?? undefined));
					if (refresh.restoreView) {
						if (incoming.viewState?.mode) {
							setMode(incoming.viewState.mode);
						}
						if (incoming.viewState?.theme) {
							setThemeChoice(incoming.viewState.theme === 'workbench' ? 'workbench' : chooseTheme(incoming.viewState.theme, readWorkbenchTheme(true)));
						}
						if (typeof incoming.viewState?.inspectorOpen === 'boolean') {
							setInspectorOpen(incoming.viewState.inspectorOpen);
						}
						const storedGraph = parseGraphPresentation(incoming.viewState?.graph);
						if (storedGraph) {
							presentGraph({ type: 'restore', state: storedGraph });
						}
						if (incoming.viewState?.viewports) {
							viewport.current = { ...viewport.current, ...incoming.viewState.viewports };
						}
					}
					// Stored graph pins carry the ids of their last save; follow them by address like the canvas does.
					const graphIdMap = refresh.restoreView
						? new Map([...viewStateIdMap(incoming.graph.nodes, incoming.viewState?.addresses, incoming.renamed), ...idMap])
						: idMap;
					if (graphIdMap.size) {
						presentGraph({ type: 'rekey', map: graphIdMap });
					}
					if (sameArch && rebaseBase) {
						rebaseBase = noteConflicts(rebaseBase, projected.architecture, incoming.graph.sourceRevision, idMap);
					} else if (!sameArch) {
						pendingConflictsRef.current = [];
						setPendingConflicts([]);
						setConflictDialogOpen(false);
					}
					// A history checkpoint is a saved project state. Undo must start from it.
					// Any other refresh, including a file changed outside the canvas, rebases
					// so unsaved canvas edits and the undo stack stay intact.
					if (incoming.historyCheckpoint) {
						pendingConflictsRef.current = [];
						setPendingConflicts([]);
						setConflictDialogOpen(false);
						dispatch({ type: 'replace', architecture: projected.architecture });
					} else {
						dispatch(sameArch ? { type: 'rebase', architecture: projected.architecture, ...(rebaseBase ? { base: rebaseBase } : {}), ...(idMap.size ? { rekey: idMap } : {}), preserveConflicts: true } : { type: 'replace', architecture: projected.architecture });
					}
					setHostBaseline(projected.architecture);
					hostBaselineRef.current = projected.architecture;
					if (sameArch && (idMap.size > 0 || Object.keys(projected.idRemap).length > 0)) {
						const validIds = new Set([
							...projected.architecture.resources.map(r => r.id),
							...projected.architecture.items.map(i => i.id),
						]);
						setSelectedIds(prev => [...new Set(prev.map(id => projected.idRemap[id] ?? id))].filter(id => validIds.has(id)));
						setWorkspaceResourceId(prev => {
							if (!prev) { return prev; }
							const next = projected.idRemap[prev] ?? prev;
							if (!projected.architecture.resources.some(r => r.id === next)) {
								setWorkspaceOpen(false);
								return '';
							}
							return next;
						});
					} else if (!sameArch && incoming.viewState?.selectedId && projected.architecture.resources.some(r => r.id === incoming.viewState?.selectedId)) {
						setSelectedId(incoming.viewState.selectedId);
						if (incoming.viewState.focusedWorkspaceOpen) {
							setWorkspaceResourceId(incoming.viewState.selectedId);
							setWorkspaceOpen(true);
						}
					} else {
						// A resource saved for the first time continues under the service's node id.
						setSelectedIds(current => current.map(id => projected.idRemap[id] ?? id));
					}
					setWorkspaceResourceId(current => projected.idRemap[current] ?? current);
					if (incoming.notice?.message) {
						setMessage(incoming.notice.message);
					} else if (!saved) {
						setMessage('');
					}
					break;
				}
				case 'selectNode':
					if (incoming.nodeId) {
						const wanted = incoming.nodeId;
						const match = architectureRef.current.resources.find(item => item.id === wanted || resourceIdentity(item) === wanted || resourceIdentity(item).toLowerCase() === wanted.toLowerCase());
						const resolvedId = match?.id ?? wanted;
						setSelectedId(resolvedId);
						setOverview(false);
						setDeploymentOpen(false);
						setInspectorOpen(true);
						setInspectorCategory('resources');
						setDetailTab('form');
						setPendingFocusId(resolvedId);
						// A Problems row was clicked: scroll the form to its field and mark it.
						if (incoming.fieldPath) {
							setPendingField({ id: 'host-issue', resourceId: resolvedId, path: incoming.fieldPath, severity: 'error', message: '' });
						}
					} else {
						setSelectedId('');
					}
					break;
				case 'jsonDocumentSaved': {
					const target = architectureRef.current.resources.find(item => item.id === incoming.nodeId);
					const kind = target && policyKind(resourceDefinition(target).type, incoming.attribute);
					if (!target || !kind) { setMessage('The resource for this JSON is no longer on the canvas.'); break; }
					try {
						dispatch({ type: 'update', id: target.id, patch: applyPolicy(target, incoming.attribute, JSON.parse(incoming.content) as Json) });
						setMessage('Updated ' + target.name + ' ' + incoming.attribute + ' from the JSON editor. Save writes it to Terraform.');
					} catch { setMessage('The saved JSON could not be read.'); }
					break;
				}
				case 'architectureRenamed': {
					const reply = renameReplyRef.current;
					renameReplyRef.current = null;
					reply?.(incoming.ok ? undefined : incoming.message ?? 'CloudForge could not rename this architecture.');
					if (incoming.ok) { setMessage('Renamed architecture to ' + incoming.name); }
					break;
				}
				case 'notice':
					setHostNotice(incoming.notice);
					if (incoming.notice?.message) {
						setMessage(incoming.notice.message);
					}
					// A file change ended the check or save that was waiting on the old revision.
					if (incoming.notice?.kind === 'stale') {
						setValidating(false);
						setPlanning(false);
						setInitializingOffline(false);
						setSaving(false);
						setOrganiseBusy(false);
					}
					break;
				case 'empty':
					setMessage(incoming.start ? '' : incoming.message);
					if (incoming.start) {
						// Nothing is open: clear the last architecture and offer to start one. A drawing not yet
						// saved stays: the host re-sends this when the project changes under the start screen.
						if (incoming.clear) {
							setLibraryProvider(undefined);
							setHostCloudRegions({});
							setSearch('');
							setModuleProvider(undefined);
							clearStartCanvasDraft();
							setSketch(null);
							sketchSaveRef.current = { inFlight: false, again: false, saved: null };
						}
						const keepDrawing = !incoming.clear && !hostGraphRef.current && (hasStartCanvasContent(architectureRef.current) || !!sketchRef.current);
						// A drawing from before sketches were kept by the host comes back once and becomes a sketch.
						const restoredDraft = !keepDrawing && !incoming.clear ? loadStartCanvasDraft() : null;
						if (!keepDrawing) {
							setDrawing(!!restoredDraft);
							setSketch(restoredDraft ? { key: ++sketchKeyRef.current, name: 'Recovered drawing', draft: false } : null);
							sketchSaveRef.current = { inFlight: false, again: false, saved: null };
						}
						hostArchitectureIdRef.current = null;
						hostGraphRef.current = null;
						hostBaselineRef.current = null;
						savedFilesRef.current = null;
						updateAutoCodeSave(noteAutoSaveScopeChanged(autoCodeSaveRef.current, undefined));
						setSaving(false);
						setHostSnapshot(null);
						setHostBaseline(null);
						setHostNotice(null);
						nativeProjectionBase.current = null;
						const emptyLive = initialLiveProjectionState();
						liveProjectionRef.current = emptyLive;
						setLiveProjection(emptyLive);
						pendingConflictsRef.current = [];
						setPendingConflicts([]);
						setConflictDialogOpen(false);
						setHasSourceById({});
						if (!keepDrawing) {
							setSelectedIds([]);
							dispatch({ type: 'replace', architecture: restoredDraft ?? blankArchitecture() });
							if (restoredDraft) {
								setMessage('Restored your drawing from the last session. It is now kept in Recent sketches.');
							}
						}
						setStartContext(incoming.start);
					}
					break;
				case 'componentList':
					setComponents(incoming.components.map(parseComponent).filter((item): item is Component => !!item));
					setComponentHome({ project: incoming.project, loose: incoming.loose });
					if (incoming.saved) { setNamingComponent(incoming.saved); }
					if (incoming.message) { setMessage(incoming.message); }
					break;
				case 'sketchList':
					setSketchLists({ recent: incoming.sketches, deleted: incoming.deleted });
					break;
				case 'sketchSaved': {
					const open = sketchRef.current;
					const state = sketchSaveRef.current;
					// An answer for a sketch already left is not for this one. A rename carries no key.
					if (open && (incoming.key === undefined ? open.id === incoming.sketch.id : open.key === incoming.key)) {
						if (incoming.key !== undefined) { state.inFlight = false; setSketchSaving(false); }
						setSketchError('');
						// Renamed while its first save was under way: that name still has to reach the host.
						const renamed = !open.id && incoming.sketch.draft && open.name !== NEW_SKETCH_NAME && open.name !== incoming.sketch.name;
						setSketch({ id: incoming.sketch.id, key: open.key, name: renamed ? open.name : incoming.sketch.name, draft: !!incoming.sketch.draft, file: incoming.sketch.file, savedAt: incoming.sketch.updatedAt });
						if (renamed) { hostBridge.post({ type: 'sketchRename', sketchId: incoming.sketch.id, name: open.name }); }
						clearStartCanvasDraft();
						if (state.again) {
							state.again = false;
							if (architectureRef.current !== state.saved) { postSketchSave(); }
						}
					}
					break;
				}
				case 'sketchSaveFailed':
					if (incoming.key !== undefined && incoming.key !== sketchRef.current?.key) { break; }
					sketchSaveRef.current.inFlight = false;
					sketchSaveRef.current.again = false;
					setSketchSaving(false);
					setSketchError(incoming.message);
					break;
				case 'sketchLoaded': {
					// A new sketch started while this one was loading stays.
					if (hostGraphRef.current || sketchRef.current) { break; }
					const loaded = readSketch(incoming.architecture);
					if (!loaded) { hostBridge.post({ type: 'sketchClose' }); setMessage(`${incoming.sketch.name} is damaged and cannot be opened.`); break; }
					sketchSaveRef.current = { inFlight: false, again: false, saved: loaded };
					setSketch({ id: incoming.sketch.id, key: ++sketchKeyRef.current, name: incoming.sketch.name, draft: !!incoming.sketch.draft, file: incoming.sketch.file, savedAt: incoming.sketch.updatedAt });
					setSketchError(incoming.message ?? '');
					setSelectedIds([]);
					dispatch({ type: 'replace', architecture: loaded });
					sketchSaveRef.current.saved = loaded;
					setDrawing(true);
					break;
				}
				case 'startIntent':
					if (hostGraphRef.current) { break; }
					if (incoming.intent === 'newProject') {
						setSetupError('');
						setSetupOpen(true);
					} else if (incoming.intent === 'openSketch') {
						closeSketchRef.current();
						if (incoming.sketchId) { hostBridge.post({ type: 'sketchOpen', sketchId: incoming.sketchId }); }
					} else {
						startQuickSketchRef.current();
					}
					break;
				case 'projectSetupResult':
					setSetupBusy(false);
					if (incoming.ok) {
						setSetupOpen(false);
						setMessage('Project created. Opening it…');
					} else if (!incoming.cancelled) {
						setSetupError(incoming.message ?? 'CloudForge could not create the project.');
					}
					break;
				case 'directoryLookup': setDirectoryPick(incoming); break;
				case 'catalogueTypes':
					registerServiceTypes(incoming.types);
					break;
				case 'resourceValues': {
					// Show what the files say: the values go into the baseline, and the canvas is rebased
					// onto it, so file values appear without replacing any unsaved canvas edit.
					const graph = hostGraphRef.current;
					const parsed = parseResourceValues(incoming.values);
					const base = hostBaselineRef.current;
					if (!graph || !base || !parsed || parsed.sourceRevision !== graph.sourceRevision || incoming.sourceRevision !== graph.sourceRevision) {
						break;
					}
					const last = lastFileValuesRef.current;
					let hydrated = hydrateResourceValues(base, graph, parsed.resources, parsed.variables, last?.architectureId === graph.architectureId && !last.values.truncated && !parsed.truncated ? last.values : undefined, parsed.outputs, liveSchemasRef.current, architectureRef.current.variables);
					if (drawsMoreCopies(hydrated, base)) { copiesArrived.current = true; }
					hydrated = makeRoomForCopies(hydrated, base, justPlaced.current, last?.architectureId !== graph.architectureId);
					justPlaced.current = new Set();
					lastFileValuesRef.current = { architectureId: graph.architectureId, values: parsed };
					setScaffoldInventory(parseScaffoldInventory((incoming.values as { scaffold?: unknown } | null)?.scaffold));
					sourceValuesRef.current = parsed;
					setSourceValues(parsed.resources);
					setSourceMeta({ variables: parsed.variables, outputs: parsed.outputs, variableFiles: parsed.variableFiles });
					if (hydrated !== base) {
						const rebaseBase = noteConflicts(acknowledgeSaved(base, lastSaved.current, hydrated), hydrated, graph.sourceRevision);
						dispatch({ type: 'rebase', architecture: hydrated, base: rebaseBase, preserveConflicts: true });
						setHostBaseline(hydrated);
						hostBaselineRef.current = hydrated;
					}
					break;
				}
				case 'resourceDraftRendered':
					setSchemaPreviews(prev => ({ ...prev, [incoming.resourceId]: parseSchemaPreview(incoming.preview) ?? null }));
					break;
				case 'liveProjection': {
					const projection = incoming.projection;
					if (!hostGraphRef.current || projection.architectureId !== hostGraphRef.current.architectureId) {
						break;
					}
					if (projection.status !== 'saved' && projection.generation < liveProjectionRef.current.generation) {
						break;
					}
					const nextLive = reduceLiveProjectionState(liveProjectionRef.current, { type: 'incoming', payload: projection });
					liveProjectionRef.current = nextLive;
					setLiveProjection(nextLive);
					if (projection.status === 'saved' && nativeProjectionBase.current && hostBaselineRef.current) {
						// The refresh that follows takes the canvas from these unsaved edits to the files in one step. Going back
						// to the last files first made a new block disappear and come back, often in another place.
						const saved = sourceValuesRef.current;
						setSourceMeta({ variables: saved?.variables, outputs: saved?.outputs, variableFiles: saved?.variableFiles });
					}
					if (projection.status === 'invalid' || projection.status === 'stale' || projection.status === 'unavailable' || projection.status === 'saved' || !projection.graph) {
						break;
					}
					const liveGraph = projection.graph;
					// The disk baseline stays what the files last said. The unsaved editor
					// overlay is rebased onto the canvas only, so a later save still sees
					// those edits and does not treat the buffer as already written.
					const fileBaseline = nativeProjectionBase.current ?? hostBaselineRef.current;
					const priorBaseline = fileBaseline && withUndecided(fileBaseline, pendingConflictsRef.current);
					const idMap = snapshotIdMap(liveGraph.nodes, [architectureRef.current, priorBaseline, hostBaselineRef.current]);
					const rekey = createRekeyer(idMap);
					if (idMap.size && hostBaselineRef.current) {
						// What the files say gets the same new ids as the canvas, or the next refresh would mix up two numberings.
						const renamed = rekey(hostBaselineRef.current);
						hostBaselineRef.current = renamed;
						setHostBaseline(renamed);
					}
					const previousBaseline = rekey(priorBaseline);
					const projected = projectGraphSnapshotToArchitecture(liveGraph, {
						previousArchitecture: refreshPrevious(previousBaseline, rekey(architectureRef.current)),
					});
					const parsedValues = parseResourceValues(projection.resourceValues);
					let nextBaseline = projected.architecture;
					if (parsedValues && parsedValues.sourceRevision === liveGraph.sourceRevision) {
						const last = lastFileValuesRef.current;
						const previousValues = liveFileValues.current ?? (last?.architectureId === liveGraph.architectureId ? last.values : undefined);
						liveFileValues.current = parsedValues;
						nextBaseline = hydrateResourceValues(
							projected.architecture,
							liveGraph,
							parsedValues.resources,
							parsedValues.variables,
							!previousValues?.truncated && !parsedValues.truncated ? previousValues : undefined,
							parsedValues.outputs,
							liveSchemasRef.current,
							architectureRef.current.variables,
						);
						setScaffoldInventory(parseScaffoldInventory((projection.resourceValues as { scaffold?: unknown } | null)?.scaffold));
						setSourceMeta({ variables: parsedValues.variables, outputs: parsedValues.outputs, variableFiles: parsedValues.variableFiles });
					}
					if (priorBaseline) { noteConflicts(priorBaseline, nextBaseline, liveGraph.sourceRevision, idMap); }
					let rebaseBase = priorBaseline;
					if (priorBaseline) {
						const placed = placeOnCanvas(nextBaseline, priorBaseline, architectureRef.current, projected.unplaced, rekey);
						nextBaseline = placed.architecture;
						rebaseBase = placed.base;
					}
					nativeProjectionBase.current = nextBaseline;
					// An editor echo already represented by the current canvas must not erase its Undo step.
					if (!idMap.size && JSON.stringify(architectureRef.current.variables) === JSON.stringify(nextBaseline.variables) &&
						terraformCode(architectureRef.current) === terraformCode(nextBaseline)) { break; }
					dispatch({
						type: 'rebase',
						architecture: nextBaseline,
						...(rebaseBase ? { base: rebaseBase } : {}),
						...(idMap.size ? { rekey: idMap } : {}),
						preserveConflicts: true,
					});
					setHasSourceById(projected.hasSourceById);
					if (idMap.size > 0 || Object.keys(projected.idRemap).length > 0) {
						const id = (value: string) => idMap.get(value) ?? value;
						const graphIdMap = new Map([...idMap]);
						presentGraph({ type: 'rekey', map: graphIdMap });
						const validIds = new Set([
							...nextBaseline.resources.map(r => r.id),
							...nextBaseline.items.map(i => i.id),
						]);
						setSelectedIds(prev => [...new Set(prev.map(item => projected.idRemap[item] ?? id(item)))].filter(item => validIds.has(item)));
						setWorkspaceResourceId(prev => {
							if (!prev) { return prev; }
							const nextId = projected.idRemap[prev] ?? id(prev);
							if (!nextBaseline.resources.some(r => r.id === nextId)) {
								setWorkspaceOpen(false);
								return '';
							}
							return nextId;
						});
					}
					break;
				}
				case 'liveSchema': {
					const key = schemaKey(incoming.typeName, incoming.kind ?? incoming.schema?.kind);
					if (incoming.schema) {
						registerLiveFormSchema(incoming.schema);
						setLiveSchemas(prev => ({ ...prev, [key]: incoming.schema! }));
					} else {
						if (incoming.kind !== 'dataSource') { clearFormAttributes(incoming.typeName); }
						setLiveSchemas(prev => { const next = { ...prev }; delete next[key]; return next; });
					}
					break;
				}
				case 'cloudRegions':
					if (incoming.data.discovery) {
						setHostCloudRegions(prev => ({ ...prev, [incoming.data.provider]: incoming.data }));
					} else {
						setOfflineRegions(prev => ({ ...prev, [incoming.data.provider]: incoming.data }));
					}
					break;
				case 'invalidateOfferings':
					setHostCloudRegions(prev => {
						if (!incoming.provider) { return {}; }
						const next = { ...prev };
						delete next[incoming.provider];
						return next;
					});
					for (const key of offeringPendingRef.current.keys()) {
						if (!incoming.provider || key.startsWith(incoming.provider === 'google' ? 'gcp' : incoming.provider)) {
							offeringPendingRef.current.delete(key);
						}
					}
					if (!incoming.provider || incoming.provider === 'azure') {
						setAzureVmSizesByLocation({});
						setAzureAksVersionsByLocation({});
						setAzureDiskSkusByLocation({});
						setAzureVmImagesByLocation({});
						setAzurePostgresSkusByLocation({});
						setAzureStorageSkusByLocation({});
						setAzureResourceGroupsState({ loading: false, data: null });
						setAzureExistingByType({});
					}
					if (!incoming.provider || incoming.provider === 'aws') {
						setAwsInstanceTypesByRegion({});
						setAwsEksVersionsByRegion({});
						setAwsRdsOfferingsByKey({});
						setAwsAzsByRegion({});
						setAwsVpcsByRegion({});
					}
					if (!incoming.provider || incoming.provider === 'google') {
						setGcpMachineTypesByLocation({});
						setGcpGkeVersionsByLocation({});
						setGcpSqlTiersByLocation({});
						setGcpZonesByLocation({});
						setGcpNetworksState({ loading: false, data: null });
					}
					break;
				case 'azureVmSizes':
					if (!acceptOfferingResponse(`azureVmSizes:${incoming.data.location}`)) { break; }
					setAzureVmSizesByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'costBadges':
					setCostBadges(incoming.data);
					break;
				case 'studioState':
					setAssistant(before => incoming.mentions || before?.scope !== incoming.scope ? incoming : { ...incoming, mentions: before.mentions });
					break;
				case 'changeAsks':
					setChangeAsks(incoming.data);
					break;
				case 'buildDraft':
					setBuildDraft(incoming.data);
					break;
				case 'guidedPreview':
					setGuided(incoming.data);
					break;
				case 'canvasComments':
					setCanvasComments(incoming.data && Array.isArray(incoming.data.items) ? incoming.data : null);
					break;
				case 'canvasAgents':
					setAgentMarks(incoming.marks);
					setAgentPlayers(incoming.players);
					// The marks come before the files they are about: this is the design before the change.
					{ const before = hostBaselineRef.current ?? architectureRef.current; setAgentEdits(edits => followEdits(edits, incoming.marks, before)); }
					break;
				case 'agentCanvas':
					agentCall.current?.(incoming);
					break;
				case 'canvasPages': {
					const pages = projectPages.hear(incoming.pages);
					setPageStates(projectPages.states());
					if (pages.length) { dispatch({ type: 'pageText', pages }); }
					break;
				}
				case 'canvasPageKept': case 'canvasPagePicked': case 'canvasNote':
					pageNews.current?.(incoming);
					break;
				case 'pageAnswer':
					pageAsks.hear(incoming.answer);
					break;
				case 'canvasAnswer':
					if (askingRef.current?.requestId === incoming.requestId) { setAnswered({ ...askingRef.current, id: incoming.id, problem: incoming.problem }); setAsking(undefined); }
					break;
				case 'azureVmPrices':
					setAzureVmPricesByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'resourceCosts': {
					const next = new Map<string, string>();
					for (const badge of incoming.badges) {
						if (typeof badge.address === 'string' && typeof badge.label === 'string' && badge.address.length > 0 && badge.address.length <= 300 && badge.label.length > 0 && badge.label.length <= 40 && !/[\u0000-\u001f]/.test(badge.address + badge.label)) {
							next.set(badge.address, badge.label);
						}
					}
					setCostByAddress(next);
					break;
				}
				case 'azureAksVersions':
					if (!acceptOfferingResponse(`azureAksVersions:${incoming.data.location}`)) { break; }
					setAzureAksVersionsByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'azureDiskSkus':
					if (!acceptOfferingResponse(`azureDiskSkus:${incoming.data.location}`)) { break; }
					setAzureDiskSkusByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'azureVmImages':
					if (!acceptOfferingResponse(`azureVmImages:${incoming.data.location}`)) { break; }
					setAzureVmImagesByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'awsInstanceTypes':
					if (!acceptOfferingResponse(`awsInstanceTypes:${incoming.data.region}`)) { break; }
					setAwsInstanceTypesByRegion(prev => ({ ...prev, [incoming.data.region]: { loading: false, data: incoming.data } }));
					break;
				case 'awsEksVersions':
					if (!acceptOfferingResponse(`awsEksVersions:${incoming.data.region}`)) { break; }
					setAwsEksVersionsByRegion(prev => ({ ...prev, [incoming.data.region]: { loading: false, data: incoming.data } }));
					break;
				case 'gcpMachineTypes':
					if (!acceptOfferingResponse(`gcpMachineTypes:${incoming.data.location}`)) { break; }
					setGcpMachineTypesByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'gcpGkeVersions':
					if (!acceptOfferingResponse(`gcpGkeVersions:${incoming.data.location}`)) { break; }
					setGcpGkeVersionsByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'azurePostgresSkus':
					if (!acceptOfferingResponse(`azurePostgresSkus:${incoming.data.location}`)) { break; }
					setAzurePostgresSkusByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'awsRdsOfferings': {
					const rdsKey = `${incoming.data.region}|${incoming.data.engine}`;
					if (!acceptOfferingResponse(`awsRdsOfferings:${rdsKey}`)) { break; }
					setAwsRdsOfferingsByKey(prev => ({ ...prev, [rdsKey]: { loading: false, data: incoming.data } }));
					break;
				}
				case 'gcpSqlTiers':
					if (!acceptOfferingResponse(`gcpSqlTiers:${incoming.data.location}`)) { break; }
					setGcpSqlTiersByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'azureStorageSkus':
					if (!acceptOfferingResponse(`azureStorageSkus:${incoming.data.location}`)) { break; }
					setAzureStorageSkusByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'awsAvailabilityZones':
					if (!acceptOfferingResponse(`awsAvailabilityZones:${incoming.data.region}`)) { break; }
					setAwsAzsByRegion(prev => ({ ...prev, [incoming.data.region]: { loading: false, data: incoming.data } }));
					break;
				case 'gcpZones':
					if (!acceptOfferingResponse(`gcpZones:${incoming.data.location}`)) { break; }
					setGcpZonesByLocation(prev => ({ ...prev, [incoming.data.location]: { loading: false, data: incoming.data } }));
					break;
				case 'cloudResources':
					setCloudLists(current => ({ ...current, [cloudListKey(incoming.data.provider, incoming.data.region)]: { loading: false, data: incoming.data } }));
					break;
				case 'azureExistingResources':
					if (!acceptOfferingResponse(`azureExisting:${incoming.data.resourceType}`)) { break; }
					setAzureExistingByType(prev => ({ ...prev, [incoming.data.resourceType]: { loading: false, data: incoming.data } }));
					break;
				case 'azureResourceGroups':
					if (!acceptOfferingResponse('azureResourceGroups')) { break; }
					setAzureResourceGroupsState({ loading: false, data: incoming.data });
					break;
				case 'awsVpcs':
					if (!acceptOfferingResponse(`awsVpcs:${incoming.data.region}`)) { break; }
					setAwsVpcsByRegion(prev => ({ ...prev, [incoming.data.region]: { loading: false, data: incoming.data } }));
					break;
				case 'gcpNetworks':
					if (!acceptOfferingResponse('gcpNetworks')) { break; }
					setGcpNetworksState({ loading: false, data: incoming.data });
					break;
				case 'dependencyReport':
					setDependencyReport(incoming.report);
					break;
				case 'exportAuditReport':
					setExportAuditReport(incoming.report);
					break;
				case 'offlineMirrorReadiness':
					setOfflineMirrorReadiness(incoming.report);
					break;
				case 'engineInitOfflineReport':
					setInitializingOffline(false);
					setInitializingProviders(false);
					if (incoming.report) {
						setEngineInitReport(incoming.report);
						const label = incoming.report.engine === 'openTofu' ? 'OpenTofu' : 'Terraform';
						setMessage(`${label} init: ${incoming.report.status} (${incoming.report.durationMs} ms)`);
					} else if (incoming.error) {
						setMessage(incoming.error);
					}
					break;
				case 'deployContext':
					setDeployVarFiles(incoming.varFiles);
					setDeployAutoVarFiles(incoming.autoVarFiles ?? []);
					setDeployEnvironment(incoming.environment);
					setDeployTargetSummary(incoming.targetSummary);
					setDeployStateSummary(incoming.stateSummary);
					setIsLinkedRepository(incoming.isLinkedRepository);
					if (incoming.engineChoice) {
						setEngineChoiceState(incoming.engineChoice);
					}
					if ('selectedVarFile' in incoming) {
						setSelectedVarFile(incoming.selectedVarFile && incoming.varFiles.includes(incoming.selectedVarFile) ? incoming.selectedVarFile : undefined);
					} else {
						setSelectedVarFile(prev => prev && incoming.varFiles.includes(prev) ? prev : undefined);
					}
					break;
				case 'moduleInspection': {
					const modKey = incoming.modulePath.join('.');
					setModuleInspections(prev => ({
						...prev,
						[modKey]: { loading: false, inspection: incoming.inspection, error: incoming.error },
					}));
					break;
				}
				case 'validationRunUpdate':
					setValidationRun(incoming.run);
					setValidating(incoming.run.outcome === 'running');
					if (incoming.run.outcome !== 'running') {
						setMessage('Validation ' + incoming.run.outcome.replaceAll('_', ' ') + ' (' + incoming.run.coverage + ' coverage)');
					}
					break;
				case 'detectedEngines':
					setDetectedEngines(incoming.engines);
					break;
				case 'engineValidateReport':
					setValidating(false);
					if (incoming.report) {
						setEngineReport(incoming.report);
						setMessage((incoming.report.engine === 'openTofu' ? 'OpenTofu' : 'Terraform') + ' validate: ' + (incoming.report.valid ? 'valid' : incoming.report.errorCount + ' error(s)'));
					} else if (incoming.error) {
						setMessage(incoming.error);
					}
					break;
				case 'deployment':
					if (incoming.deployment.architectureId !== hostGraphRef.current?.architectureId) { break; }
					setDeployment(incoming.deployment);
					// A new deploy or destroy opens the Centre; later updates leave the user where they are.
					if (incoming.deployment.stage === 'planning') { setDeploymentOpen(true); }
					if (incoming.deployment.stage === 'succeeded') { setCloudDrift(undefined); setCheckedDrift(undefined); }
					break;
				case 'cloudDrift':
					if (incoming.drift.architectureId !== hostGraphRef.current?.architectureId) { break; }
					setCloudDrift(incoming.drift);
					if (incoming.drift.stage === 'checked') { setCheckedDrift(incoming.drift); }
					if (incoming.drift.stage === 'checking' && !changesShownRef.current) { setInspectorOpen(true); setDetailTab('deploy'); }
					break;
				case 'enginePlanReport':
					setPlanning(false);
					if (incoming.report) {
						setEnginePlanReport(incoming.report); setEnginePlanAt(Date.now());
						const label = incoming.report.engine === 'openTofu' ? 'OpenTofu' : 'Terraform';
						setMessage(incoming.report.status === 'planned'
							? `${label} plan: +${incoming.report.summary.create} ~${incoming.report.summary.update} ±${incoming.report.summary.replace} -${incoming.report.summary.delete} (${incoming.report.outputChanges.length} outputs)`
							: `${label} plan reported diagnostics`);
					} else if (incoming.error) {
						setMessage(incoming.error);
					}
					break;
				case 'draftSavePreview':
					if (autoCodeSaveRef.current.phase === 'preview') {
						if (!autoCodeSaveRef.current.active) {
							updateAutoCodeSave(noteAutoSaveSuperseded(autoCodeSaveRef.current));
							setSaving(false);
							startAutoCodeSaveRef.current();
							break;
						}
						const activeScope = autoCodeSaveRef.current.active.request.scopeKey;
						if (activeScope && activeScope !== autoSaveScopeKey(hostGraphRef.current)) {
							updateAutoCodeSave(noteAutoSaveScopeChanged(autoCodeSaveRef.current, autoSaveScopeKey(hostGraphRef.current)));
							setSaving(false);
							break;
						}
						if (!incoming.result.ok) {
							failAutoSaveRef.current(incoming.result.error);
							break;
						}
						if (isAutoSaveSuperseded(autoCodeSaveRef.current)) {
							// A newer edit to this file arrived while the preview was in flight: drop it and re-drain.
							updateAutoCodeSave(noteAutoSaveSuperseded(autoCodeSaveRef.current));
							startAutoCodeSaveRef.current();
							break;
						}
						const blockReason = shouldBlockAutoSaveApply({
							fileName: incoming.result.preview.fileName,
							hasConflicts: pendingConflictsRef.current.length > 0,
							dirtyFiles: liveProjectionRef.current.dirtyFiles,
							invalidFiles: liveProjectionRef.current.invalidFiles.map(entry => entry.relativePath),
						});
						if (blockReason) {
							updateAutoCodeSave(noteAutoSaveSuperseded(suspendAutoSavePreview(autoCodeSaveRef.current)));
							setSaving(false);
							break;
						}
						if (autoSaveRemovals.current.has(incoming.result.preview.fileName) && !incoming.result.preview.addedLines && !incoming.result.preview.removedLines) {
							// Only the deletion is left, and that is the person's to confirm.
							updateAutoCodeSave(noteAutoSaveFailed(autoCodeSaveRef.current));
							setSaving(false);
							setAutoSaveOutcome({ fileName: incoming.result.preview.fileName, state: 'error', scopeKey: activeScope, detail: 'What you deleted is still in the file. Review the draft to remove it.' });
							startAutoCodeSaveRef.current();
							break;
						}
						updateAutoCodeSave(noteAutoSavePreviewReady(autoCodeSaveRef.current));
						hostBridge.post({ type: 'applyDraftSave', fileName: incoming.result.preview.fileName, contents: autoCodeSaveRef.current.active!.contents, previewToken: incoming.result.preview.previewToken, auto: true });
						break;
					}
					setSaving(false);
					if (incoming.result.ok) {
						setSavePreview(incoming.result.preview);
						setSaveError(null);
					} else {
						setSavePreview(null);
						setSaveError(incoming.result.error);
					}
					break;
				case 'draftSaveApplied':
					if (autoCodeSaveRef.current.phase === 'apply') {
						setSaving(false);
						const activeReq = autoCodeSaveRef.current.active?.request;
						if (activeReq?.scopeKey && activeReq.scopeKey !== autoSaveScopeKey(hostGraphRef.current)) {
							updateAutoCodeSave(noteAutoSaveScopeChanged(autoCodeSaveRef.current, autoSaveScopeKey(hostGraphRef.current)));
							break;
						}
						if (incoming.result.ok && activeReq && autoSavePreviewArchitecture.current) {
							const savedFile = incoming.result.applied.fileName;
							const removalsLeft = autoSaveRemovals.current.has(savedFile);
							const savedState = autoSavePreviewArchitecture.current;
							savedFilesRef.current = { state: removalsLeft && hostBaselineRef.current ? withUnsavedRemovals(savedState, hostBaselineRef.current, savedFile) : savedState, files: new Set([savedFile]) };
							autoSaveRetries.current = 0;
							// Q03 / TF-04: wait for the acknowledged disk revision (or a later refresh if skipped) before draining.
							updateAutoCodeSave(noteAutoSaveApplied(autoCodeSaveRef.current, incoming.result.applied.newSourceRevision, hostGraphRef.current?.sourceRevision));
							if (!removalsLeft) { setSrMessage('Saved ' + savedFile); }
							setAutoSaveOutcome({ fileName: savedFile, state: 'saved', scopeKey: activeReq.scopeKey, ...(removalsLeft ? { review: true, detail: 'What you deleted is still in the file. Review the draft to remove it.' } : {}) });
						} else {
							failAutoSaveRef.current(incoming.result.ok ? { code: 'STALE_SOURCE', message: 'The editor changed during save. Review the Terraform draft.' } : incoming.result.error);
						}
						break;
					}
					setSaving(false);
					if (incoming.result.ok) {
						setSaveDialogOpen(false);
						setSavePreview(null);
						setSaveError(null);
						savedFilesRef.current = { state: draftCheckedRef.current ?? architectureRef.current, files: new Set([incoming.result.applied.fileName]) };
						setSrMessage('Saved ' + incoming.result.applied.fileName + ' · rev ' + incoming.result.applied.newSourceRevision.slice(0, 8));
					} else {
						setSaveError(incoming.result.error);
					}
					break;
				case 'saveAllPreview': {
					const direct = directSaveFiles.current;
					directSaveFiles.current = undefined;
					if (direct) {
						const preview = incoming.result.ok && incoming.result.preview;
						if (preview && canSaveDirectly(direct, preview) && saveAllCheckedRef.current === architectureRef.current &&
							evaluateSaveReadiness({
								targetFiles: direct, diskSourceRevision: hostGraphRef.current?.sourceRevision,
								previewSourceRevision: preview.sourceRevision, hasPreview: true, busy: false,
								liveProjection: liveProjectionRef.current, pendingConflicts: pendingConflictsRef.current,
							}).canSave) {
							hostBridge.post({ type: 'applySaveAll', previewToken: preview.previewToken });
							break;
						}
						setSaveAllOpen(true);
					}
					setSaving(false);
					if (incoming.result.ok) {
						const preview = incoming.result.preview;
						setSaveAllPreview(preview);
						setSaveAllError(null);
						// The canvas can differ from the copy it loaded while the merge still
						// writes nothing, which is what a template add leaves behind. A layout
						// or catalogue-icon refresh can replace that object before this reply
						// arrives. Catch the baseline up when the Terraform is still the same,
						// so Organise is not stuck behind a save that cannot run.
						if (savePreviewMatchesDisk(preview) && !saveAllDeferredRef.current.length) {
							const adopted = baselineAfterEmptySavePreview(architectureRef.current, saveAllCheckedRef.current, hostGraphRef.current);
							if (adopted) {
								setHostBaseline(adopted);
								hostBaselineRef.current = adopted;
								setMessage('Nothing to save: the Terraform files already match the canvas.');
							}
						}
					} else {
						setSaveAllPreview(null);
						setSaveAllError(incoming.result.error);
					}
					break;
				}
				case 'blockMovePreview':
					setOrganiseBusy(false);
					if (incoming.result.ok) {
						setOrganisePreview(incoming.result.preview);
						setOrganiseError(null);
					} else {
						setOrganisePreview(null);
						setOrganiseError(incoming.result.error);
					}
					break;
				case 'jumpToStep':
					dispatch({ type: 'jumpTo', index: incoming.index });
					break;
				case 'openSessionPin': {
					const pin = sessionPinsRef.current.find(item => item.id === incoming.id);
					if (pin) { dispatch({ type: 'applyContent', architecture: pin.architecture, label: `Went back to ${pin.label}` }); }
					break;
				}
				case 'recoverCanvasBackup': {
					recoveringRef.current = incoming.files;
					directSaveFiles.current = undefined;
					saveAllDeferredRef.current = [];
					setSaveAllDeferredFiles([]);
					setSaveAllFiles(incoming.files.map(file => file.fileName));
					setSaveAllPreview(null);
					setSaveAllError(null);
					setSaving(true);
					setSaveAllOpen(true);
					hostBridge.post({ type: 'requestSaveAllPreview', files: incoming.files });
					setMessage('Unsaved canvas changes from ' + new Date(incoming.savedMs).toLocaleString() + ' are back. Review them, then save. Closing keeps them for next time.');
					break;
				}
				case 'saveAllApplied':
					setSaving(false);
					if (recoveringRef.current) {
						if (incoming.result.ok) {
							recoveringRef.current = undefined;
							setSaveAllOpen(false);
							setSaveAllPreview(null);
							setSaveAllError(null);
							hostBridge.post({ type: 'canvasBackup', files: [], recovered: true });
							setMessage('Recovered and saved ' + incoming.result.applied.files.map(file => file.fileName).join(', ') + ' · rev ' + incoming.result.applied.newSourceRevision.slice(0, 8));
						} else {
							setSaveAllError(incoming.result.error);
						}
						break;
					}
					if (movingRef.current) {
						// A file move is a source change only: the refresh brings the new files; nothing
						// on the canvas was saved, so no file adopts the canvas version.
						movingRef.current = false;
						setOrganiseBusy(false);
						if (incoming.result.ok) {
							setOrganiseOpen(false);
							setOrganisePreview(null);
							setOrganiseError(null);
							setMessage('Organised files: ' + incoming.result.applied.files.map(file => file.fileName).join(', ') + ' · rev ' + incoming.result.applied.newSourceRevision.slice(0, 8));
						} else {
							setOrganiseError(incoming.result.error);
						}
						break;
					}
					if (incoming.result.ok) {
						const remaining = saveAllDeferredRef.current;
						saveAllDeferredRef.current = [];
						setSaveAllDeferredFiles([]);
						setSaveAllOpen(false);
						setSaveAllPreview(null);
						setSaveAllError(null);
						savedFilesRef.current = { state: saveAllCheckedRef.current ?? architectureRef.current, files: new Set(incoming.result.applied.files.map(file => file.fileName)) };
						const savedList = incoming.result.applied.files.map(file => file.fileName).join(', ');
						const deferredSuffix = remaining.length > 0
							? ` · ${remaining.length} pending for next Save (${remaining.join(', ')})`
							: '';
						(remaining.length ? setMessage : setSrMessage)('Saved ' + savedList + ' · rev ' + incoming.result.applied.newSourceRevision.slice(0, 8) + deferredSuffix);
					} else {
						setSaveAllError(incoming.result.error);
						setSaveAllOpen(true);
					}
					break;
				case 'runValidation':
					setInspectorOpen(true);
					setDetailTab('issues');
					if (!incoming.localOnly && hostArchitectureIdRef.current) {
						setValidating(true);
						hostBridge.post({ type: 'requestValidation', scope: incoming.scope, ...(incoming.nodeId ? { nodeId: incoming.nodeId } : {}) });
					}
					break;
				case 'cancelValidation':
					setValidating(false);
					setMessage('Validation cancelled');
					break;
				case 'openCloudImport':
					openCloudImport(incoming.provider);
					break;
				case 'openExport': {
					const exportMenu = document.querySelector<HTMLDetailsElement>('.shell-export');
					if (exportMenu) {
						exportMenu.open = true;
						exportMenu.querySelector('summary')?.focus();
					}
					break;
				}
				case 'placeReadyModule':
					setPendingModule(incoming); break;
				case 'openTemplates':
					// Templates live in the Template Library.
					hostBridge.post({ type: 'runHostAction', action: 'openTemplateLibrary' });
					break;
				case 'organiseImportedFile':
					openOrganiseRef.current(incoming.fileName);
					break;
				case 'requestTemplateLayout': {
					const addresses = incoming.addresses ? new Set(incoming.addresses) : undefined;
					hostBridge.post({ type: 'templateLayout', requestId: incoming.requestId, layout: hostGraphRef.current ? buildTemplateLayout(architectureRef.current, addresses) : null });
					break;
				}
				case 'applyTemplateLayout': {
					const layout = parseTemplateLayout(incoming.layout);
					if (!layout || !Object.keys(layout.resources).length && !layout.board) {
						break;
					}
					pendingTemplateLayouts.current = [...pendingTemplateLayouts.current, { architectureId: incoming.architectureId, templateName: incoming.templateName, layout, remaps: incoming.remaps, placement: incoming.placement, since: Date.now() }];
					setPendingLayoutTick(tick => tick + 1);
					break;
				}
				case 'applyBundleLayout':
					try {
						pendingBundleLayout.current = parseBundledArchitecture(incoming.architecture).architecture;
						setPendingLayoutTick(tick => tick + 1);
					} catch {
						setMessage('The bundle layout could not be read; the Terraform was imported without it.');
					}
					break;
				case 'exportResult':
					setMessage(incoming.message);
					break;
				case 'focusModeChanged':
					setFocusMode(incoming.active);
					break;
				case 'editCommand':
					runEditCommand(incoming.command);
					break;
				case 'editorSaved':
					directSaveFiles.current = undefined;
					setSaving(false);
					setSrMessage('Saved ' + incoming.fileName + ' in the editor.');
					break;
				case 'autoSaveSetting':
					if (autoSaveMode.current !== incoming.mode) {
						deferredAutoSaves.current.clear();
						autoSaveDue.current = false;
					}
					autoSaveMode.current = incoming.mode;
					autoSaveDelay.current = incoming.delay;
					setAdviceDismissed(incoming.adviceDismissed);
					break;
				case 'autoSaveDue':
					if (!['onFocusChange', 'onWindowChange'].includes(autoSaveMode.current)) { break; }
					autoSaveDue.current = !!liveEditBatch.current;
					for (const request of deferredAutoSaves.current.values()) {
						if (request.scopeKey === autoSaveScopeKey(hostGraphRef.current)) {
							updateAutoCodeSave(enqueueAutoSave(autoCodeSaveRef.current, request));
						}
					}
					deferredAutoSaves.current.clear();
					startAutoCodeSaveRef.current();
					break;
				case 'requestSave':
					if (flushSync(() => document.dispatchEvent(new Event('cloudforge-before-save', { cancelable: true })))) {
						keyboardSaveRef.current();
					}
					break;
			}
			} catch (err) {
				setSaving(false);
				setValidating(false);
				setPlanning(false);
				setInitializingOffline(false);
				setMessage(err instanceof Error ? 'Canvas update error: ' + err.message : 'Canvas update failed; refresh to recover.');
			}
		});
		hostBridge.post({ type: 'ready' });
		return unsubscribe;
	}, [hostBridge, setSelectedId, updateAutoCodeSave]);

	// Request live version-matched Rust FormSchema when a resource is selected in hosted mode.
	useEffect(() => {
		if (!hostBridge.isHosted || !selected || selected.kind === 'module') {
			return;
		}
		const typeName = resourceDefinition(selected).type;
		const key = schemaKey(typeName, selected.blockKind);
		if (!typeName || typeName === 'resource' || liveSchemas[key] || requestedSchemasRef.current.has(key)) {
			return;
		}
		requestedSchemasRef.current.add(key);
		hostBridge.post({ type: 'requestSchema', kind: selected.blockKind === 'data' ? 'dataSource' : 'resource', typeName });
	}, [hostBridge, selected, liveSchemas, hostSnapshot]);

	// Mirror selection back to the extension host's native CloudForge Graph tree.
	useEffect(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		hostBridge.post({ type: 'selectNode', nodeId: selectedId || null });
	}, [hostBridge, selectedId]);

	const pictureViewMoved = useCanvasPicture({
		architecture: shownDesign,
		theme,
		architectureId: hostBridge.isHosted ? hostSnapshot?.architectureId : undefined,
		view: () => {
			const seen = viewport.current.visual;
			const area = document.querySelector('main.canvas .react-flow')?.getBoundingClientRect();
			return seen && area ? { ...seen, width: area.width, height: area.height } : undefined;
		},
		send: (architectureId, content) => hostBridge.post({ type: 'canvasPicture', architectureId, content }),
	});

	// Persist Studio presentation state (mode, theme, selection, panels, viewports, node positions)
	// back to the extension host's workspaceState when connected to a real workspace architecture.
	useEffect(() => {
		if (!hostBridge.isHosted || !hostSnapshot) {
			return;
		}
		const send = () => {
			pendingViewStateRef.current = null;
			hostBridge.post({
				type: 'viewState',
				state: buildHostViewState({
					libraryProvider,
					architecture,
					mode,
					theme: themeChoice,
					selectedId,
					focusedWorkspaceOpen: workspaceOpen,
					inspectorOpen,
					libraryOpen,
					viewports: viewport.current,
					graph: serialiseGraphPresentation(graphPresentation),
				}),
			});
		};
		sendViewStateRef.current = send;
		// The send is kept so a window that hides, reloads or closes can flush it at once (see the effect below).
		pendingViewStateRef.current = send;
		if (flushViewStateNowRef.current) {
			flushViewStateNowRef.current = false;
			send();
			return undefined;
		}
		const timer = setTimeout(send, 350);
		return () => clearTimeout(timer);
	}, [hostBridge, hostSnapshot, architecture, mode, themeChoice, selectedId, workspaceOpen, inspectorOpen, libraryOpen, libraryProvider, graphPresentation]);

	// Panning and zooming change nothing else, so they are saved on their own.
	const canvasViewMoved = useCallback(() => {
		pictureViewMoved();
		const send = sendViewStateRef.current;
		if (!send) { return; }
		pendingViewStateRef.current = () => sendViewStateRef.current?.();
		clearTimeout(viewMovedTimer.current);
		viewMovedTimer.current = setTimeout(() => pendingViewStateRef.current?.(), 350);
	}, [pictureViewMoved]);

	// Send a pending debounced view state at once when the webview hides, reloads or closes, so the last move is kept.
	useEffect(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		const flush = () => {
			const send = pendingViewStateRef.current;
			if (send) {
				send();
			}
		};
		window.addEventListener('pagehide', flush);
		window.addEventListener('beforeunload', flush);
		document.addEventListener('visibilitychange', flush);
		return () => {
			window.removeEventListener('pagehide', flush);
			window.removeEventListener('beforeunload', flush);
			document.removeEventListener('visibilitychange', flush);
		};
	}, [hostBridge]);

	const inspectModulePath = useCallback((modulePath: readonly string[]) => {
		if (!hostBridge.isHosted || !hostSnapshot || modulePath.length === 0) {
			return;
		}
		const modKey = modulePath.join('.');
		setModuleInspections(prev => ({
			...prev,
			[modKey]: { loading: true, inspection: prev[modKey]?.inspection ?? null },
		}));
		hostBridge.post({ type: 'requestModule', modulePath });
	}, [hostBridge, hostSnapshot]);

	const inspectModuleResource = useCallback((moduleName: string) => {
		if (moduleName) {
			inspectModulePath([moduleName]);
		}
	}, [inspectModulePath]);

	const openResource = useCallback((id: string) => {
		setSelectedId(id);
		setOverview(false); setDeploymentOpen(false); setInspectorOpen(true); setInspectorCategory('resources'); setDetailTab('form');
		setPendingFocusId(id);
	}, [setSelectedId]);
	useEffect(()=>{if(pendingField&&selectedId===pendingField.resourceId&&detailTab==='form'){focusResourceField(document.querySelector('#resource-inspector'),pendingField.path);setPendingField(undefined);}},[pendingField,selectedId,detailTab]);
	function showIssues(filter: IssueSeverityFilter = 'all'){setIssueFilter(filter);setInspectorOpen(true);setDetailTab('issues');}
	function showDeploy(){setInspectorOpen(true);setDetailTab('deploy');}
	/**
	 * Top-bar rename. In CloudForge it renames the architecture in the project (marker only, no
	 * files move) and the refreshed graph brings the new name to every view; the sample preview
	 * just renames the local draft.
	 */
	function renameArchitecture(name: string): Promise<string | undefined> {
		if (!hostBridge.isHosted || !hostSnapshot) {
			dispatch({ type: 'renameArchitecture', name });
			return Promise.resolve(undefined);
		}
		renameReplyRef.current?.('Superseded by a newer rename.');
		return new Promise(resolve => {
			const timer = window.setTimeout(() => { if (renameReplyRef.current === done) { renameReplyRef.current = null; resolve('CloudForge did not answer. Try again.'); } }, 15000);
			const done = (failure: string | undefined) => { window.clearTimeout(timer); resolve(failure); };
			renameReplyRef.current = done;
			hostBridge.post({ type: 'renameArchitecture', name });
		});
	}
	function revealIssue(finding:Diagnostic){
		const input = inputOfFinding(finding);
		if (input) { setInspectorOpen(true); setInspectorCategory('variables'); setDetailTab('form'); showRow('var.' + input); return; }
		// A multi-resource finding fits every target on the canvas, then opens the first one's field.
		if(finding.targets&&finding.targets.length>1){void flow?.fitView({nodes:finding.targets.map(target=>({id:target.resourceId})),padding:0.3,maxZoom:1.2});}
		else if(finding.resourceId){void flow?.fitView({nodes:[{id:finding.resourceId}],padding:0.5,maxZoom:1.2});}
		openResource(finding.resourceId);setPendingField(finding.targets?.[0]?{...finding,path:finding.targets[0].path}:finding);
	}
	function openIssueLocation(finding:Diagnostic){if(finding.location&&finding.sourceRevision){hostBridge.post({type:'openSourceLocation',sourceRevision:finding.sourceRevision,fileName:finding.location.fileName,line:finding.location.line,column:finding.location.column});}}

	const runHostValidation = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		setValidating(true);
		hostBridge.post({ type: 'requestValidation', scope: 'architecture' });
	}, [hostBridge]);

	const runHostEngineValidate = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		setValidating(true);
		hostBridge.post(requestEngine ? { type: 'requestEngineValidate', engine: requestEngine } : { type: 'requestEngineValidate' });
	}, [hostBridge, requestEngine]);

	const runHostEnginePlan = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		setPlanning(true);
		hostBridge.post({
			type: 'requestEnginePlan',
			...(requestEngine ? { engine: requestEngine } : {}),
			...(selectedVarFile ? { varFile: selectedVarFile } : {}),
		});
	}, [hostBridge, requestEngine, selectedVarFile]);

	const runHostEngineInit = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		setInitializingProviders(true);
		hostBridge.post(requestEngine ? { type: 'requestEngineInit', engine: requestEngine } : { type: 'requestEngineInit' });
	}, [hostBridge, requestEngine]);

	const runHostEngineInitOffline = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		setInitializingOffline(true);
		hostBridge.post(requestEngine ? { type: 'requestEngineInitOffline', engine: requestEngine } : { type: 'requestEngineInitOffline' });
	}, [hostBridge, requestEngine]);

	const runHostFormatArchitecture = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		hostBridge.post({ type: 'runHostAction', action: 'formatArchitecture' });
	}, [hostBridge]);

	/** The selected resources, and everything drawn inside a selected container, as Terraform addresses. */
	const saveSelectionAsTemplate = useCallback((ids: string[]) => {
		const current = architectureRef.current;
		const chosen = new Set<string>();
		for (const resource of current.resources.filter(item => ids.includes(item.id))) {
			chosen.add(resource.id);
			for (const child of visualDescendants(current, resource.id)) { chosen.add(child.id); }
		}
		const addresses = [...new Set(current.resources.filter(item => chosen.has(item.id)).map(resourceIdentity))];
		if (!addresses.length) { setMessage('Select at least one resource to save as a template.'); return; }
		hostBridge.post({ type: 'saveSelectionAsTemplate', addresses: addresses.slice(0, 2000) });
	}, []);
	const runHostExportPortableBundle = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		hostBridge.post({ type: 'runHostAction', action: 'exportPortableBundle' });
	}, [hostBridge]);

	const [identityReviewAction,setIdentityReviewAction] = useState<'deployArchitecture'|'destroyDeployment'>();
	const requestDeployment = (action: 'deployArchitecture'|'destroyDeployment') => {
		if (identityReview(architecture).length) { setIdentityReviewAction(action); return; }
		hostBridge.post({type:'runHostAction',action,...(selectedVarFile ? {varFile:selectedVarFile}: {})});
	};

	const selectDeployVarFile = useCallback((varFile: string | undefined) => {
		setSelectedVarFile(varFile);
		if (hostBridge.isHosted) {
			hostBridge.post({ type: 'selectVarFile', ...(varFile ? { varFile } : {}) });
		}
	}, [hostBridge]);

	const openDeploySourceFile = useCallback((fileName: string, line?: number) => {
		const snapshot = hostGraphRef.current;
		if (!hostBridge.isHosted || !snapshot) {
			return;
		}
		hostBridge.post({ type: 'openSourceLocation', sourceRevision: snapshot.sourceRevision, fileName, ...(line !== undefined ? { line } : {}) });
	}, [hostBridge]);

	const openDeployCloudAccounts = useCallback((provider?: 'azure' | 'aws' | 'google') => {
		if (!hostBridge.isHosted) {
			return;
		}
		hostBridge.post({ type: 'openCloudAccounts', ...(provider ? { provider } : {}) });
	}, [hostBridge]);
	const runHostDeploy = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		requestDeployment('deployArchitecture');
	}, [hostBridge, selectedVarFile, architecture]);

	const checkCloud = useCallback(() => {
		hostBridge.post({ type: 'runHostAction', action: 'checkCloudDrift', ...(selectedVarFile ? { varFile: selectedVarFile } : {}) });
	}, [hostBridge, selectedVarFile]);

	const comparedChanges = useMemo(() => deployChanges({ drift: checkedDrift, deployment, preview: enginePlanReport && { ...enginePlanReport, ...(enginePlanAt ? { at: enginePlanAt } : {}) } }), [checkedDrift, deployment, enginePlanReport, enginePlanAt]);
	const runHostDestroy = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		requestDeployment('destroyDeployment');
	}, [hostBridge, selectedVarFile, architecture]);

	const runHostUpgradeProvider = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		hostBridge.post({ type: 'runHostAction', action: 'upgradeProvider' });
	}, [hostBridge]);

	const openDraftSave = useCallback((requestedFileName?: string) => {
		if (!hostBridge.isHosted) {
			return;
		}
		if (pendingConflictsRef.current.length > 0) {
			setConflictDialogOpen(true);
			setMessage('Resolve source conflicts before saving to Terraform.');
			return;
		}
		if (autoCodeSaveRef.current.phase !== 'idle') { setMessage('Wait for the automatic code save to finish.'); return; }
		const targetFile = requestedFileName ?? defaultTargetTfFile(architecture, selectedId || undefined);
		const payload = buildDraftSavePayload(architecture, targetFile, selectedId || undefined, hostSnapshot, hostBaseline);
		setSaveFileName(payload.fileName);
		draftCheckedRef.current = architecture;
		setSaveContents(payload.contents);
		setSavePreview(null);
		setSaveError(null);
		setSaveDialogOpen(true);
		setSaving(true);
		hostBridge.post({ type: 'requestDraftSavePreview', ...payload });
	}, [hostBridge, architecture, selectedId, hostSnapshot, hostBaseline]);

	const liveEditBatch = useRef<{ before: Architecture; errors: ReadonlySet<string>; scopeKey: string; timer?: ReturnType<typeof setTimeout> } | null>(null);
	const cancelLiveEditBatch = useCallback(() => {
		if (liveEditBatch.current?.timer) { clearTimeout(liveEditBatch.current.timer); }
		liveEditBatch.current = null;
	}, []);
	useEffect(() => cancelLiveEditBatch, [cancelLiveEditBatch]);
	const startAutoCodeSave = useCallback(() => {
		const currentScope = autoSaveScopeKey(hostSnapshot);
		const cleaned = noteAutoSaveScopeChanged(autoCodeSaveRef.current, currentScope);
		if (cleaned !== autoCodeSaveRef.current) {
			updateAutoCodeSave(cleaned);
		}
		const state = autoCodeSaveRef.current;
		// Explicit save review owns the save channel while it is open.
		if (!hostBridge.isHosted || saveDialogOpen || saveAllOpen || !canBeginAutoSave(state) || !hostSnapshot) { return; }
		const live = liveProjectionRef.current;
		const blockedFiles = {
			hasConflicts: pendingConflictsRef.current.length > 0,
			dirtyFiles: live.dirtyFiles,
			invalidFiles: live.invalidFiles.map(entry => entry.relativePath),
		};
		let payload: (ReturnType<typeof buildDraftSavePayload> & { focusedOnly?: true }) | undefined;
		const current = architectureRef.current;
		const declarations = sourceValuesRef.current?.variables;
		const next = beginAutoSave(state, request => {
			// A form edit can wait behind an editor buffer. Use the rebased model when its file is ready.
			const draft = request.architecture ?? current;
			const edit = declarations && hostBaseline ? variableTerraformEdits(hostBaseline, draft, declarations).get(request.fileName) : undefined;
			const resourcesUseFile = projectSourceFiles(draft).includes(request.fileName) || !!hostBaseline && projectSourceFiles(hostBaseline).includes(request.fileName);
			// Leave the resources out only when they did not change: after this save the whole file counts as saved.
			const variablesOnly = (edit || request.variableFile) && (!resourcesUseFile || !!hostBaseline
				&& terraformCode(draft, undefined, request.fileName) === terraformCode(hostBaseline, undefined, request.fileName));
			const normal = variablesOnly ? { fileName: request.fileName, contents: '', baseContents: '', removeAddresses: [], renames: [] }
				: buildDraftSavePayload(draft, request.fileName, request.resourceId, hostSnapshot, hostBaseline);
			payload = edit ? { ...normal, focusedOnly: true, contents: [normal.contents, ...edit.contents].filter(Boolean).join('\n\n'), baseContents: [normal.baseContents, ...edit.base].filter(Boolean).join('\n\n'), removeAddresses: [...normal.removeAddresses, ...edit.removeAddresses] } : normal;
			return payload.contents;
		}, request => (!request.variableFile || !!declarations) && !shouldBlockAutoSaveApply({ ...blockedFiles, fileName: request.fileName }));
		if (!payload || !next.active) { return; }
		autoSavePreviewArchitecture.current = next.active.request.architecture ?? current;
		// A deletion waits for the person's review. The other edits of the file do not wait with it.
		if (payload.removeAddresses.length) { autoSaveRemovals.current.add(payload.fileName); payload = withoutRemovals(payload); }
		else { autoSaveRemovals.current.delete(payload.fileName); }
		updateAutoCodeSave(next);
		setSaving(true);
		hostBridge.post({ type: 'requestDraftSavePreview', fileName: payload.fileName, contents: payload.contents, removeAddresses: payload.removeAddresses, renames: payload.renames, baseContents: payload.baseContents, allowSecrets: payload.allowSecrets, focusedOnly: payload.focusedOnly });
	}, [hostBridge, hostSnapshot, hostBaseline, saveDialogOpen, saveAllOpen, updateAutoCodeSave]);
	const startAutoCodeSaveRef = useRef<() => void>(() => undefined);
	startAutoCodeSaveRef.current = startAutoCodeSave;
	const failAutoSaveRef = useRef((_error: { readonly code: string; readonly message: string }) => undefined as void);
	failAutoSaveRef.current = error => {
		const request = autoCodeSaveRef.current.active?.request;
		// The files changed while the save was on its way. The canvas takes them in and the same edit is saved again.
		const retry = error.code === 'STALE_SOURCE' && autoSaveRetries.current < AUTO_SAVE_RETRIES;
		autoSaveRetries.current = retry ? autoSaveRetries.current + 1 : 0;
		updateAutoCodeSave(noteAutoSaveFailed(autoCodeSaveRef.current, retry));
		setSaving(false);
		if (request && !retry) { setAutoSaveOutcome({ fileName: request.fileName, state: 'error', scopeKey: request.scopeKey, detail: error.message }); }
		// The refreshed files have to reach the canvas first.
		if (retry) { setTimeout(() => startAutoCodeSaveRef.current(), 300); } else { startAutoCodeSaveRef.current(); }
	};
	const syncEditor = useCallback((draft: Architecture, fileName: string) => {
		const graph = hostGraphRef.current;
		if (!graph || !hostBaselineRef.current || pendingConflictsRef.current.length) { return; }
		const baseline = hostBaselineRef.current;
		const payload = buildDraftSavePayload(draft, fileName, undefined, graph, baseline);
		// Undo can restore the baseline object itself. A disk save omits its base
		// in this case, but the open editor still needs the inverse change.
		const baseContents = draft === baseline ? payload.contents : payload.baseContents;
		if (payload.allowSecrets || payload.removeAddresses.length || payload.renames.length || !baseContents) { return; }
		hostBridge.post({ type: 'syncEditor', sourceRevision: graph.sourceRevision, fileName,
			contents: payload.contents, baseContents });
	}, [hostBridge]);
	const autoApplyCode = useCallback((nextArchitecture: Architecture, fileName: string, resourceId?: string) => {
		if (autoSaveMode.current === 'off') { syncEditor(nextArchitecture, fileName); return; }
		if (autoSaveMode.current !== 'afterDelay') {
			deferredAutoSaves.current.set(fileName, { fileName, scopeKey: autoSaveScopeKey(hostGraphRef.current) });
			return;
		}
		// Q02 / TF-01: coalesce per file and bind to the originating workspace/architecture scope.
		const scopeKey = autoSaveScopeKey(hostGraphRef.current);
		updateAutoCodeSave(enqueueAutoSave(autoCodeSaveRef.current, { architecture: nextArchitecture, fileName, ...(resourceId ? { resourceId } : {}), ...(scopeKey ? { scopeKey } : {}) }));
		startAutoCodeSave();
	}, [startAutoCodeSave, updateAutoCodeSave, syncEditor]);
	useEffect(() => { if (!saveDialogOpen && !saveAllOpen) { startAutoCodeSave(); } }, [saveDialogOpen, saveAllOpen, startAutoCodeSave, pendingConflicts, liveProjection.dirtyFiles, liveProjection.invalidFiles, sourceMeta.variables]);
	useEffect(() => {
		// Q03: drain the next queued file only once the acknowledged disk revision is observed.
		const next = noteAutoSaveRevisionObserved(autoCodeSaveRef.current, hostSnapshot?.sourceRevision);
		if (next !== autoCodeSaveRef.current) {
			updateAutoCodeSave(next);
			startAutoCodeSave();
		}
		reportSaveHoldRef.current();
	}, [hostSnapshot?.sourceRevision, startAutoCodeSave, updateAutoCodeSave]);

	// Errors an edit brings in hold it back until the person has seen them. An input to declare or fill in is no reason to: its declaration may be the very thing to save.
	const formFindings = useRef(findings);
	formFindings.current = findings.filter(item => !isInputFinding(item));
	const dispatchLiveCanvasEdit = useCallback((action: Action) => {
		const scopeKey = autoSaveScopeKey(hostGraphRef.current);
		if (hostBridge.isHosted && scopeKey) {
			const batch = liveEditBatch.current?.scopeKey === scopeKey ? liveEditBatch.current : { before: architectureRef.current, errors: new Set(formFindings.current.filter(issue => issue.source === 'local' && issue.severity === 'error').map(findingKey)), scopeKey };
			cancelLiveEditBatch();
			liveEditBatch.current = batch;
			batch.timer = setTimeout(() => {
				liveEditBatch.current = null;
				const scopeKey = batch.scopeKey;
				if (scopeKey !== autoSaveScopeKey(hostGraphRef.current) || !hostBaselineRef.current) { return; }
				const current = architectureRef.current;
				const declarations = sourceValuesRef.current?.variables;
				const editedVariables = declarations ? variableTerraformEdits(batch.before, current, declarations) : undefined;
				const files = new Set([...(editedVariables?.keys() ?? []), ...projectSourceFiles(batch.before), ...projectSourceFiles(current)]);
				for (const fileName of files) {
					if (!editedVariables?.has(fileName) && terraformCode(current, undefined, fileName) === terraformCode(batch.before, undefined, fileName)) { continue; }
					const ids = new Set(current.resources.filter(item => resourceSourceFile(item) === fileName).map(item => item.id));
					const blockers = editedVariables?.has(fileName) ? [] : errorsFromEdit(formFindings.current.filter(issue => issue.source === 'local' && issue.severity === 'error' && ids.has(issue.resourceId)), batch.errors);
					if (blockers.length && autoSaveMode.current !== 'off') {
						// Name the field: the error is often in another resource of the same file than the one being edited.
						const owner = current.resources.find(item => item.id === blockers[0].resourceId);
						setAutoSaveOutcome({ fileName, state: 'error', scopeKey, blocker: blockers[0], detail: `This edit is not in the file yet, because of ${owner ? resourceTitle(owner, current) + ': ' : ''}${blockers[0].message}${blockers.length > 1 ? ` (and ${blockers.length - 1} more)` : ''}` });
						continue;
					}
					if (autoSaveMode.current === 'off') {
						if (!editedVariables?.has(fileName)) { syncEditor(current, fileName); }
						continue;
					}
					const variableFile = editedVariables?.has(fileName) || autoCodeSaveRef.current.pending.some(request => request.fileName === fileName && request.variableFile);
					if (autoSaveMode.current !== 'afterDelay' && !autoSaveDue.current) {
						deferredAutoSaves.current.set(fileName, { fileName, scopeKey, variableFile });
						continue;
					}
					updateAutoCodeSave(enqueueAutoSave(autoCodeSaveRef.current, { fileName, scopeKey, variableFile }));
				}
				autoSaveDue.current = false;
				startAutoCodeSaveRef.current();
			}, autoSaveMode.current === 'afterDelay' ? autoSaveDelay.current : 300);
		}
		dispatch(action);
	}, [hostBridge.isHosted, cancelLiveEditBatch, updateAutoCodeSave, syncEditor]);

	const selectDraftSaveProjectFile = useCallback((nextFileName: string) => {
		if (!hostBridge.isHosted) {
			return;
		}
		const payload = buildDraftSavePayload(architecture, nextFileName, selectedId || undefined, hostSnapshot, hostBaseline);
		setSaveFileName(payload.fileName);
		draftCheckedRef.current = architecture;
		setSaveContents(payload.contents);
		setSavePreview(null);
		setSaveError(null);
		setSaving(true);
		hostBridge.post({ type: 'requestDraftSavePreview', fileName: payload.fileName, contents: payload.contents, removeAddresses: payload.removeAddresses, renames: payload.renames, baseContents: payload.baseContents, allowSecrets: payload.allowSecrets });
	}, [hostBridge, architecture, selectedId, hostSnapshot, hostBaseline]);

	const refreshDraftSavePreview = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		const payload = buildDraftSavePayload(architecture, saveFileName, selectedId || undefined, hostSnapshot, hostBaseline);
		draftCheckedRef.current = architecture;
		setSaveContents(payload.contents);
		setSavePreview(null);
		setSaveError(null);
		setSaving(true);
		hostBridge.post({ type: 'requestDraftSavePreview', fileName: payload.fileName, contents: payload.contents, removeAddresses: payload.removeAddresses, renames: payload.renames, baseContents: payload.baseContents, allowSecrets: payload.allowSecrets });
	}, [hostBridge, architecture, saveFileName, selectedId, hostSnapshot, hostBaseline]);

	const applyHostDraftSave = useCallback(() => {
		if (!hostBridge.isHosted || !savePreview) {
			return;
		}
		setSaving(true);
		hostBridge.post({
			type: 'applyDraftSave',
			fileName: savePreview.fileName,
			contents: saveContents,
			previewToken: savePreview.previewToken,
		});
	}, [hostBridge, savePreview, saveContents]);

	const projectFileAdditions = useMemo(() => hostSnapshot ? missingProjectFiles(architecture, scaffoldInventory) : [], [architecture, scaffoldInventory, hostSnapshot]);

	const requestSaveAll = useCallback((includeProjectFiles: boolean = addProjectFiles, direct = false) => {
		directSaveFiles.current = undefined;
		recoveringRef.current = undefined;
		saveAllCheckedRef.current = architecture;
		// Without the file's declarations a variable change cannot be written; say so rather than drop it.
		if (hostBaseline && !sourceValuesRef.current?.variables && JSON.stringify(hostBaseline.variables ?? []) !== JSON.stringify(architecture.variables ?? [])) {
			setSaving(false);
			setSaveAllOpen(true);
			setSaveAllError({ code: 'VARIABLES_UNREAD', message: 'Variable changes cannot be saved because the project files could not be read. Reload the architecture and try again.' });
			return;
		}
		const payloads = changedFilePayloads(architecture, hostSnapshot, hostBaseline, sourceValuesRef.current?.variables);
		const planned = planSaveAllBatch(payloads, includeProjectFiles ? projectFileAdditions : []);
		setSaveAllFiles(payloads.map(payload => payload.fileName));
		saveAllDeferredRef.current = planned.deferredFileNames;
		setSaveAllDeferredFiles(planned.deferredFileNames);
		setSaveAllPreview(null);
		setSaveAllError(null);
		if (!planned.batchFiles.length) {
			setSaving(false);
			setSaveAllOpen(true);
			setSaveAllError({ code: 'NO_CHANGES', message: 'The canvas has no unsaved changes to Terraform files.' });
			return;
		}
		if (direct && !planned.deferredFileNames.length && planned.batchFiles.every(file =>
			!file.allowSecrets && !file.removeAddresses?.length && !file.renames?.length)) {
			directSaveFiles.current = planned.batchFiles.map(file => file.fileName);
		} else {
			setSaveAllOpen(true);
		}
		setSaving(true);
		hostBridge.post({ type: 'requestSaveAllPreview', files: planned.batchFiles, ...(directSaveFiles.current ? { direct: true } : {}) });
	}, [hostBridge, architecture, hostSnapshot, hostBaseline, addProjectFiles, projectFileAdditions]);

	const toggleProjectFiles = useCallback((include: boolean) => {
		setAddProjectFiles(include);
		requestSaveAll(include);
	}, [requestSaveAll]);

	const organiseFileBlocks = useMemo(() => hostSnapshot ? organiseBlocks(architecture, hostSnapshot.nodes) : [], [architecture, hostSnapshot]);
	const organiseAdvice = useMemo(() => splitAdvice(organiseFileBlocks), [organiseFileBlocks]);
	// What was compared with the files last, and whether a save would write anything. Moving a shape or loading an icon would not.
	const [fileCheck, setFileCheck] = useState<{ readonly present?: Architecture; readonly baseline?: Architecture | null; readonly dirty: boolean }>({ dirty: false });
	const canvasDirty = canvasDiffersFromFiles(history.present, hostBaseline, fileCheck);
	const unsavedChanges = !hostBaseline ? history.past.length > 0 : history.present !== hostBaseline && fileCheck.dirty;
	// Organising moves saved blocks between files, so only Terraform the files don't have yet blocks it, not moved or resized shapes.
	const organiseDirty = useMemo(() => organiseOpen && hostSnapshot ? changedFilePayloads(architecture, hostSnapshot, hostBaseline, sourceValuesRef.current?.variables).length > 0 : false, [organiseOpen, architecture, hostSnapshot, hostBaseline]);
	const liveBanner = hostBridge.isHosted ? formatLiveProjectionBanner(liveProjection) : undefined;
	const liveBufferState = liveProjection.status === 'live'
		|| liveProjection.status === 'partial'
		|| liveProjection.status === 'invalid-stale'
		|| liveProjection.status === 'stale'
		? liveProjection.status
		: undefined;
	// Keep this preference in the Workbench workspace across service reconnects.
	const showOrganiseAdvice = !!organiseAdvice && !organiseOpen && !adviceDismissed;
	const dismissOrganiseAdvice = useCallback(() => {
		setAdviceDismissed(true);
		hostBridge.post({ type: 'dismissOrganiseAdvice' });
	}, [hostBridge]);
	const openOrganise = useCallback((fileName?: string) => {
		setOrganiseImportFile(fileName);
		setOrganisePreview(null);
		setOrganiseError(null);
		setOrganiseOpen(true);
		// A template add writes the files, then the canvas can still look dirty. Check now, so an
		// empty save preview catches the baseline up without making the user open Save first.
		if (!saving && hostSnapshot && changedFilePayloads(architecture, hostSnapshot, hostBaseline, sourceValuesRef.current?.variables).length > 0) {
			requestSaveAll();
		}
	}, [saving, hostSnapshot, architecture, hostBaseline, requestSaveAll]);
	openOrganiseRef.current = openOrganise;
	const previewOrganise = useCallback((moves: readonly { readonly address: string; readonly toFile: string }[]) => {
		if (!hostBridge.isHosted || !moves.length) { return; }
		setOrganiseBusy(true);
		setOrganisePreview(null);
		setOrganiseError(null);
		hostBridge.post({ type: 'requestBlockMovePreview', moves });
	}, [hostBridge]);
	const applyOrganise = useCallback(() => {
		if (!hostBridge.isHosted || !organisePreview) { return; }
		movingRef.current = true;
		setOrganiseBusy(true);
		hostBridge.post({ type: 'applySaveAll', previewToken: organisePreview.previewToken });
	}, [hostBridge, organisePreview]);

	const keepStudioConflict = useCallback((conflictId: string) => {
		setPendingConflicts(current => {
			const next = current.filter(item => item.id !== conflictId);
			pendingConflictsRef.current = next;
			if (!next.length) { setConflictDialogOpen(false); }
			return next;
		});
		setMessage('Kept your version. Save to write it to Terraform.');
	}, []);

	const useSourceConflict = useCallback((conflict: SourceFieldConflict) => {
		resolvedAt.current.set(architectureRef.current, [conflict]);
		dispatch({ type: 'resolveSourceConflicts', conflicts: [conflict] });
		setPendingConflicts(current => {
			const next = current.filter(item => item.id !== conflict.id);
			pendingConflictsRef.current = next;
			if (!next.length) { setConflictDialogOpen(false); }
			return next;
		});
		setMessage(conflict.scope === 'deleted' ? `Deleted ${conflict.resourceLabel}, as in the files. Undo brings it back.` : `Updated ${conflict.resourceLabel} (${conflict.fieldPath}) from Terraform source. Undo reverts this change.`);
	}, []);

	const keepAllStudioConflicts = useCallback(() => {
		pendingConflictsRef.current = [];
		setPendingConflicts([]);
		setConflictDialogOpen(false);
		setMessage('Kept all Studio draft values. Save to write them to Terraform.');
	}, []);

	const useAllSourceConflicts = useCallback(() => {
		const current = pendingConflictsRef.current;
		if (!current.length) {
			setConflictDialogOpen(false);
			return;
		}
		resolvedAt.current.set(architectureRef.current, current);
		dispatch({ type: 'resolveSourceConflicts', conflicts: current });
		pendingConflictsRef.current = [];
		setPendingConflicts([]);
		setConflictDialogOpen(false);
		setMessage(`Took over ${current.length} change${current.length === 1 ? '' : 's'} from the files. Undo reverts this.`);
	}, []);

	/** Topbar Save: one changed file opens the single-file save, several open save-all. */
	const openSave = useCallback(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		if (pendingConflictsRef.current.length > 0) {
			setConflictDialogOpen(true);
			setMessage('Resolve source conflicts before saving to Terraform.');
			return;
		}
		if (autoCodeSaveRef.current.phase !== 'idle') { setMessage('Wait for the automatic code save to finish.'); return; }
		if (!hostSnapshot) {
			// A sketch with no project: Save is "Make it a project", set up on one page.
			if (startContext && !startContext.projectOpen) { setSetupError(''); setSetupOpen(true); return; }
			// In a project: the host creates an architecture from this canvas and opens it.
			const { files, layout, problems } = sketchProject(architecture);
			if (!files.length) { setMessage(['Add a resource before saving.', ...problems].join(' ')); return; }
			if (problems.length) { setMessage(problems.join(' ')); }
			hostBridge.post({ type: 'saveAsNewArchitecture', files, layout });
			return;
		}
		const payloads = changedFilePayloads(architecture, hostSnapshot, hostBaseline, sourceValuesRef.current?.variables);
		if (payloads.length > 1 || projectFileAdditions.length) {
			setSaveAllOpen(true);
			requestSaveAll();
			return;
		}
		openDraftSave(payloads[0]?.fileName);
	}, [hostBridge, architecture, hostSnapshot, hostBaseline, requestSaveAll, openDraftSave, projectFileAdditions, startContext]);

	/** Puts the open sketch away: a saved one stays in Recent sketches, any other is removed by the host. */
	const leaveSketch = useCallback(() => {
		const open = sketchRef.current;
		const filled = hasStartCanvasContent(architectureRef.current);
		if (open && architectureRef.current !== sketchSaveRef.current.saved && (open.id || filled)) {
			postSketchSave(true);
			clearStartCanvasDraft();
		} else {
			hostBridge.post({ type: 'sketchClose' });
		}
		sketchSaveRef.current = { inFlight: false, again: false, saved: null };
		setSketchSaving(false);
		setSketchError('');
		setSelectedIds([]);
		dispatch({ type: 'replace', architecture: blankArchitecture() });
		setMessage(open?.draft && filled ? 'Removed the sketch you did not save. It stays under Deleted for 30 days.' : '');
	}, [hostBridge, postSketchSave]);
	/** Quick sketch: always a blank canvas, no name or folder asked. */
	const startQuickSketch = useCallback(() => {
		if (hostGraphRef.current) { return; }
		leaveSketch();
		setSketch({ key: ++sketchKeyRef.current, name: NEW_SKETCH_NAME, draft: true });
		setDrawing(true);
	}, [leaveSketch, setSketch]);
	const startQuickSketchRef = useRef(startQuickSketch);
	startQuickSketchRef.current = startQuickSketch;
	/** Back to the start screen. */
	const closeSketch = useCallback(() => {
		leaveSketch();
		setSketch(null);
		setDrawing(false);
	}, [leaveSketch, setSketch]);
	const closeSketchRef = useRef(closeSketch);
	closeSketchRef.current = closeSketch;
	/** Save sketch: into a file the person puts anywhere, kept up to date from then on. */
	const keepSketch = useCallback((as = false) => {
		if (!hasStartCanvasContent(architectureRef.current)) { setMessage('Draw something before saving the sketch.'); return; }
		postSketchSave(false, as ? 'as' : 'save');
		const { secrets } = portableSketch(architectureRef.current);
		setMessage(secrets ? `${secrets} secret ${secrets === 1 ? 'value is' : 'values are'} left out of the sketch file. Enter ${secrets === 1 ? 'it' : 'them'} again in the project.` : '');
	}, [postSketchSave]);
	const renameSketch = useCallback((name: string) => {
		const open = sketchRef.current;
		if (!open) { return; }
		setSketch({ ...open, name });
		if (open.id) { hostBridge.post({ type: 'sketchRename', sketchId: open.id, name }); }
	}, [hostBridge, setSketch]);
	/** What the setup page says about the open sketch. */
	const sketchBecomes = useMemo(() => {
		if (!setupOpen || !sketch || hostSnapshot) { return undefined; }
		const count = sketchResourceCount(architecture); const { problems } = sketchProject(architecture);
		return [count ? `${count === 1 ? 'Its 1 resource becomes' : `All ${count} resources become`} Terraform files. Everything you drew comes with ${count === 1 ? 'it' : 'them'}.` : 'Everything you drew comes with it. There are no Terraform resources yet.', ...problems].join(' ');
	}, [setupOpen, sketch, hostSnapshot, architecture]);
	const createProjectFromSetup = useCallback((choices: ProjectSetupChoices) => {
		const current = architectureRef.current;
		const open = sketchRef.current;
		let setup: HostProjectSetup = { name: choices.name, location: choices.location, startFrom: choices.startFrom };
		if (choices.startFrom === 'sketch') {
			const { files, layout } = sketchProject(current);
			setup = { ...setup, layout, ...(files.length ? { files } : {}), ...(open?.id ? { sketchId: open.id } : {}) };
		} else if (choices.startFrom === 'blank' && choices.cloud) {
			setup = { ...setup, files: projectStarterFiles(choices.cloud, { region: choices.region, googleProject: choices.googleProject }) };
		}
		setSetupError('');
		setSetupBusy(true);
		hostBridge.post({ type: 'createProjectFromSetup', setup });
	}, [hostBridge]);

	// A keyboard save uses the same guarded preview. Keep explicit review available from the menu.
	keyboardSaveRef.current = () => {
		if (!hostSnapshot && drawing && sketchRef.current) { keepSketch(); return; }
		if (saveAllOpen || saveDialogOpen || organiseOpen) { return; }
		if (saving) { saveAgain.current = { scope: autoSaveScopeKey(hostSnapshot), state: architecture }; return; }
		if (!hostSnapshot || pendingConflictsRef.current.length) { openSave(); return; }
		if (!changedFilePayloads(architecture, hostSnapshot, hostBaseline, sourceValuesRef.current?.variables).length) {
			setMessage('Nothing to save: the Terraform files already match the canvas.');
			return;
		}
		cancelLiveEditBatch();
		deferredAutoSaves.current.clear();
		autoSaveDue.current = false;
		requestSaveAll(false, true);
	};

	// A second Save while a write is in flight belongs to that architecture only.
	useEffect(() => {
		if (saving || !saveAgain.current) { return; }
		const { scope, state } = saveAgain.current;
		saveAgain.current = undefined;
		if (scope && scope === autoSaveScopeKey(hostSnapshot) && state === architectureRef.current && !saveAllOpen && !saveDialogOpen) {
			keyboardSaveRef.current();
		}
	}, [saving, hostSnapshot, saveAllOpen, saveDialogOpen]);

	// Tell VS Code whether the canvas has Terraform changes the files don't have yet, so its tab shows a dot.
	useEffect(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		const timer = setTimeout(() => {
			const dirty = changedFilePayloads(architecture, hostSnapshot, hostBaseline, sourceValuesRef.current?.variables).length > 0;
			if (!dirty) { setSavedMeta(history.steps?.past.at(-1) ?? null); }
			setFileCheck({ present: architecture, baseline: hostBaseline, dirty });
			// Undo can take back the edit that held a save. Nothing is paused then.
			if (hostBaseline && !dirty) { setAutoSaveOutcome(outcome => outcome?.state === 'error' ? undefined : outcome); }
			if (dirty !== reportedDirtyRef.current) {
				reportedDirtyRef.current = dirty;
				hostBridge.post({ type: 'dirtyState', dirty });
			}
		}, 0);
		return () => clearTimeout(timer);
	}, [hostBridge, architecture, hostSnapshot, hostBaseline]);

	// Keep unsaved canvas edits as a local backup (VS Code keeps unsaved editors the same way), so a
	// crash or a closed tab does not lose them. A secret typed into a field is left out. Only what Save All would write is kept; a clean canvas clears it.
	useEffect(() => {
		if (!hostBridge.isHosted) {
			return;
		}
		const timer = setTimeout(() => {
			const files = planSaveAllBatch(changedFilePayloads(withoutPlainSecrets(architecture), hostSnapshot, hostBaseline && withoutPlainSecrets(hostBaseline), sourceValuesRef.current?.variables), []).allFiles;
			const signature = files.length ? JSON.stringify(files) : '';
			if (signature === backupSentRef.current) {
				return;
			}
			backupSentRef.current = signature;
			hostBridge.post({ type: 'canvasBackup', files });
		}, canvasDirty ? 400 : 0);
		return () => clearTimeout(timer);
	}, [hostBridge, architecture, hostSnapshot, hostBaseline, canvasDirty]);

	const applySaveAll = useCallback(() => {
		if (!hostBridge.isHosted || !saveAllPreview) {
			return;
		}
		setSaving(true);
		hostBridge.post({ type: 'applySaveAll', previewToken: saveAllPreview.previewToken });
	}, [hostBridge, saveAllPreview]);

	const openConflictReviewFromSave = useCallback(() => {
		setSaveDialogOpen(false);
		setSaveAllOpen(false);
		setConflictDialogOpen(true);
	}, []);

	const draftChangeReview = useMemo(() => {
		if (!hostBridge.isHosted || !saveDialogOpen) {
			return undefined;
		}
		return buildChangeReviewSummary({
			architecture,
			baseline: hostBaseline,
			targetFiles: saveFileName ? [saveFileName] : [],
			diskSourceRevision: hostSnapshot?.sourceRevision,
			previewSourceRevision: savePreview?.sourceRevision,
			previewFileName: savePreview?.fileName,
			expectedFileName: saveFileName,
			hasPreview: !!savePreview,
			busy: saving,
			liveProjection,
			pendingConflicts,
			diagnostics: findings,
			validationRun,
			engineReport,
			enginePlanReport,
		});
	}, [hostBridge.isHosted, saveDialogOpen, architecture, hostBaseline, saveFileName, hostSnapshot?.sourceRevision, savePreview, saving, liveProjection, pendingConflicts, findings, validationRun, engineReport, enginePlanReport]);

	const saveAllChangeReview = useMemo(() => {
		if (!hostBridge.isHosted || !saveAllOpen) {
			return undefined;
		}
		const targetFiles = saveAllPreview?.files.filter(f => f.changed).map(f => f.fileName) ?? saveAllFiles;
		return buildChangeReviewSummary({
			architecture,
			baseline: hostBaseline,
			targetFiles,
			diskSourceRevision: hostSnapshot?.sourceRevision,
			previewSourceRevision: saveAllPreview?.sourceRevision,
			hasPreview: !!saveAllPreview,
			busy: saving,
			liveProjection,
			pendingConflicts,
			diagnostics: findings,
			validationRun,
			engineReport,
			enginePlanReport,
		});
	}, [hostBridge.isHosted, saveAllOpen, architecture, hostBaseline, saveAllPreview, saveAllFiles, hostSnapshot?.sourceRevision, saving, liveProjection, pendingConflicts, findings, validationRun, engineReport, enginePlanReport]);

	const errorCount = useMemo(() => findings.filter(item => item.severity === 'error').length, [findings]);
	// The form marks each field that has an open issue (a dot after its label), so an issue is easy to find and fix.
	const selectedFieldIssues = useMemo(() => selected ? fieldIssueIndex(findings, selected.id) : NO_FIELD_ISSUES, [findings, selected?.id]);
	// The project, side bar and Problems get the canvas's own checks so they count what this header counts.
	const postedChecks = useRef('');
	useEffect(() => {
		if (!hostBridge.isHosted || !hostSnapshot) {
			return;
		}
		const timer = setTimeout(() => {
			const saved = new Set(hostSnapshot.nodes.map(item => item.id)); const resources = new Map(architecture.resources.map(item => [item.id, item]));
			// A resource that is not in a file yet says what it is, so that its Problems row can name it.
			const draft = (id: string) => { const item = resources.get(id); const type = item && resourceDefinition(item).type; return item && !saved.has(id) && type && /^[a-z][a-z0-9_]{1,127}$/.test(type) ? { draft: { type, name: (item.name || 'resource').slice(0, 256), ...(item.sourceFile && /^[A-Za-z0-9._-]+\.tf$/i.test(item.sourceFile) ? { file: item.sourceFile } : {}) } } : {}; };
			const local = findings.filter(item => item.source === 'local').map(item => ({ resourceId: item.resourceId, severity: item.severity, message: item.message, ...(item.path ? { path: item.path } : {}), ...draft(item.resourceId) }));
			const key = hostSnapshot.architectureId + '\n' + JSON.stringify(local);
			if (key !== postedChecks.current) {
				postedChecks.current = key;
				hostBridge.post({ type: 'canvasChecks', findings: local });
			}
		}, 300);
		return () => clearTimeout(timer);
	}, [findings, hostSnapshot, architecture.resources]);
	const warningCount = useMemo(() => findings.filter(item => item.severity === 'warning').length, [findings]);
	const inputsNeeded = useMemo(() => findings.filter(item => item.code === INPUT_NEEDS_VALUE).length, [findings]);

	const architectureGuidance = useMemo(() => {
		if (!inspectorOpen || detailTab !== 'issues') {
			return undefined;
		}
		return evaluateArchitectureGuidance({
			isHosted: hostBridge.isHosted,
			architecture,
			diskSourceRevision: hostSnapshot?.sourceRevision,
			canvasDirty,
			liveProjection,
			pendingConflicts,
			diagnostics: findings,
			validationRun,
			engineReport,
			dependencyReport,
			exportAuditReport,
		});
	}, [inspectorOpen, detailTab, hostBridge.isHosted, architecture, hostSnapshot?.sourceRevision, canvasDirty, liveProjection, pendingConflicts, findings, validationRun, engineReport, dependencyReport, exportAuditReport]);

	const resourceGuidance = useMemo(() => {
		if (!workspaceOpen || !workspaceResource) {
			return undefined;
		}
		return evaluateResourceGuidance({
			resource: workspaceResource,
			architecture,
			diskSourceRevision: hostSnapshot?.sourceRevision,
			liveProjection,
			pendingConflicts,
			diagnostics: findings,
			liveSchemas,
			hasSource: hostBridge.isHosted && !!hasSourceById[workspaceResource.id],
		});
	}, [workspaceOpen, workspaceResource, architecture, hostSnapshot?.sourceRevision, liveProjection, pendingConflicts, findings, liveSchemas, hostBridge.isHosted, hasSourceById]);

	const variableProvenance = useMemo(() => {
		if (!inspectorOpen && !workspaceOpen) {
			return undefined;
		}
		if (!workspaceOpen && inspectorCategory !== 'variables') {
			return undefined;
		}
		return buildVariableProvenance({
			architecture,
			fileVariables: sourceMeta.variables,
			variableFiles: sourceMeta.variableFiles,
			diskSourceRevision: hostSnapshot?.sourceRevision,
			liveProjection,
			engine: dependencyReport?.engine ?? availableEngine,
		});
	}, [inspectorOpen, workspaceOpen, inspectorCategory, architecture, sourceMeta.variables, sourceMeta.variableFiles, hostSnapshot?.sourceRevision, liveProjection, dependencyReport?.engine, availableEngine]);

	const outputsProvenance = useMemo(() => {
		if (!inspectorOpen || inspectorCategory !== 'outputs') {
			return undefined;
		}
		return buildOutputsProvenance({
			architecture,
			fileOutputs: sourceMeta.outputs,
			diskSourceRevision: hostSnapshot?.sourceRevision,
			liveProjection,
			enginePlanReport,
		});
	}, [inspectorOpen, inspectorCategory, architecture, sourceMeta.outputs, hostSnapshot?.sourceRevision, liveProjection, enginePlanReport]);

	const handleGuidanceAction = useCallback((action: GuidanceAction) => {
		switch (action.kind) {
			case 'review-conflicts':
				setWorkspaceOpen(false);
				setConflictDialogOpen(true);
				return;
			case 'refresh-source':
				if (hostBridge.isHosted) {
					hostBridge.post({ type: 'refresh' });
				}
				return;
			case 'reveal-issue':
				if (action.diagnostic) {
					revealIssue(action.diagnostic);
				}
				return;
			case 'open-save-review':
				openSave();
				return;
		}
	}, [hostBridge, openSave]);

	const exportHostArtifact = useCallback((format: 'svg' | 'png' | 'pptx', prepared?: string, suffix = '') => {
		if (!hostBridge.isHosted) {
			return;
		}
		void whileWorking(async () => {
			try {
				if (format === 'pptx') {
					const { powerPointFile } = await import('./powerPointFile.ts');
					const content = toBase64(await powerPointFile(exported));
					// The extension host refuses anything larger, without a message of its own.
					if (content.length > 8 * 1024 * 1024) { throw new Error('This design has too many different icons for one PowerPoint file. Split it across fewer slides and export again.'); }
					hostBridge.post({
						type: 'exportArtifact',
						format: 'pptx',
						suggestedFileName: sanitizeDraftTfFileName((prepared ? architecture : exported).name).replace(/\.tf$/, '.pptx'),
						content,
						encoding: 'base64',
					});
					return;
				}
				const svg = prepared ?? await presentationSvg(exported);
				if (format === 'svg') {
					hostBridge.post({
						type: 'exportArtifact',
						format: 'svg',
						suggestedFileName: sanitizeDraftTfFileName((prepared ? architecture : exported).name).replace(/\.tf$/, suffix + '.svg'),
						content: svg,
						encoding: 'utf8',
					});
					return;
				}
				const blob = new Blob([svg], { type: 'image/svg+xml' });
				const url = URL.createObjectURL(blob);
				try {
					const image = new Image();
					image.src = url;
					await image.decode();
					const canvas = document.createElement('canvas');
					const scale = Math.min(2, 8192 / Math.max(image.width, image.height));
					canvas.width = Math.ceil(image.width * scale);
					canvas.height = Math.ceil(image.height * scale);
					const ctx = canvas.getContext('2d');
					if (!ctx) {
						throw new Error('PNG canvas unavailable');
					}
					ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
					const dataUrl = canvas.toDataURL('image/png');
					const base64 = dataUrl.split(',')[1] ?? '';
					hostBridge.post({
						type: 'exportArtifact',
						format: 'png',
						suggestedFileName: sanitizeDraftTfFileName((prepared ? architecture : exported).name).replace(/\.tf$/, suffix + '.png'),
						content: base64,
						encoding: 'base64',
					});
				} finally {
					URL.revokeObjectURL(url);
				}
			} catch (err) {
				setMessage(err instanceof Error ? err.message : 'Export failed');
			}
		});
	}, [hostBridge, architecture, exported]);

	const exportProjectBundle = useCallback(() => {
		void whileWorking(async () => {
			try {
				let svg: string | undefined;
				try { svg = await presentationSvg(architecture); } catch { svg = undefined; }
				const bundle = await buildProjectBundle({
					architecture,
					svg,
					source: hostBridge.isHosted
						? { mode: 'hosted', sourceRevision: hostSnapshot?.sourceRevision, status: hostSnapshot?.status, unsavedChanges: hostBaseline ? canvasDirty : history.past.length > 0 }
						: { mode: 'sample' },
				});
				if (hostBridge.isHosted) {
					hostBridge.post({ type: 'exportArtifact', format: 'bundle', suggestedFileName: bundle.fileName, content: toBase64(bundle.bytes), encoding: 'base64' });
					return;
				}
				const url = URL.createObjectURL(new Blob([bundle.bytes as BlobPart], { type: 'application/zip' }));
				const anchor = document.createElement('a');
				anchor.href = url;
				anchor.download = bundle.fileName;
				anchor.click();
				setTimeout(() => URL.revokeObjectURL(url), 1000);
				setMessage('Exported ' + bundle.fileName + ' · ' + bundle.manifest.files.length + ' files');
			} catch (err) {
				setMessage(err instanceof Error ? err.message : 'Project export failed');
			}
		});
	}, [hostBridge, architecture, hostSnapshot, hostBaseline, canvasDirty, history.past.length]);

	const importProjectBundle = useCallback((file: File) => {
		void (async () => {
			try {
				const bundle = await readProjectBundle(new Uint8Array(await file.arrayBuffer()));
				const incoming = bundle.architecture;
				const note = bundle.warnings.length ? ' · ' + bundle.warnings.join(' ') : '';
				if (!hostBridge.isHosted) {
					dispatch({ type: 'replace', architecture: incoming });
					setSelectedIds([]);
					setMessage('Opened ' + incoming.name + ' · ' + incoming.resources.length + ' resources, ' + incoming.items.length + ' drawings' + note);
				} else {
					const clashes = bundleConflicts(architecture, incoming);
					if (clashes.length) {
						setMessage('This bundle is already on the canvas (' + clashes.length + ' matching elements). Import it into an empty architecture instead.');
						return;
					}
					dispatch({ type: 'mergeArchitecture', architecture: incoming });
					setSelectedIds(incoming.resources.map(resource => resource.id));
					setMessage('Imported ' + incoming.resources.length + ' resources and ' + incoming.items.length + ' drawings from ' + incoming.name + '. Use Save to preview and write the Terraform files.' + note);
				}
				fitArchitecture(flow, incoming);
			} catch (err) {
				setMessage(err instanceof Error ? err.message : 'Unable to import that bundle');
			}
		})();
	}, [hostBridge, architecture, flow]);

	useEffect(() => {
		function handleKey(event: KeyboardEvent) {
			const target = event.target instanceof HTMLElement ? event.target : undefined;
			const action = canvasUndoFromKey({
				defaultPrevented: event.defaultPrevented,
				ctrlKey: event.ctrlKey,
				metaKey: event.metaKey,
				altKey: event.altKey,
				shiftKey: event.shiftKey,
				key: event.key,
				inField: !!target && (target.matches('input, textarea, select') || target.isContentEditable),
				readOnlyCanvas: !!target?.closest('main.canvas[data-read-only="true"]'),
			});
			if (!action) { return; }
			// Capture phase, before the webview shell. The shell preventDefaults Ctrl+Z on
			// the way back up and the workbench then runs execCommand('undo'), which edits
			// text and never reaches this stack.
			event.preventDefault();
			event.stopImmediatePropagation();
			dispatchLiveCanvasEdit({ type: action });
		}
		window.addEventListener('keydown', handleKey, true);
		return () => window.removeEventListener('keydown', handleKey, true);
	}, []);


	/** Every resource that a deployment changes, with its old and new values. */
	function showChanges() {
		setDeploymentOpen(false);
		if (modeRef.current !== 'technical') { switchMode('technical'); }
		presentGraph({ type: 'set', patch: { overlay: 'plan', ...(graphPresentation.layout === 'globe' ? { layout: 'layers' } : {}) } });
	}

	function switchMode(next: DesignMode) {
		// The renderer records its viewport on move end. A departing renderer's instance
		// may still be mounted here, so never copy it into the next renderer's slot.
		setMode(next);
		setMessage(next === 'visual' ? 'Architecture view · shared draft preserved' : 'Configuration view · shared draft preserved');
	}

	const resourceCount = architecture.resources.length;
	const addResource = useCallback((kind: ResourceKind, provider: Provider, position?: Position, parentId?:string) => {
		if (modeRef.current !== 'visual') { setErrorNotice('Switch to Architecture to add resources.'); return; }
		const id = crypto.randomUUID();
		const definition = resourceDefinition({ kind, provider });
		const placed = position ?? {
			x: 160 + (resourceCount % 3) * 250,
			y: 600 + Math.floor(Math.max(0, resourceCount - 6) / 3) * 180
		};
		const resource:Resource = {
			id, kind, provider, name: 'new-' + kind + '-' + (resourceCount + 1),
			...(hostSnapshot ? { sourceFile: newResourceFile(architecture, { kind, provider }) } : {}),
			region: availableRegion(placementRegionFor(architecture, provider, parentId), cloudRegions[provider === 'gcp' ? 'google' : provider]), settings: { ...definition.defaults },
			blocks: [],
			positions: { visual: placed, technical: placed }
		};
		const placement=visualResourcePlacement(architecture,resource,parentId); if(!placement.ok){setErrorNotice(placement.reason);return;} resource.parentId=placement.parentId; if(parentId&&parentId!==placement.parentId){resource.visualParentId=parentId;}
		dispatch({type:'add',resource});
		setSelectedId(id);
		setOverview(false); setInspectorOpen(true); setInspectorCategory('resources'); setDetailTab('form');
	}, [resourceCount,architecture,cloudRegions,hostSnapshot,setErrorNotice]);

 const addCatalogueResource = useCallback((entry: CatalogueEntry, provider: Provider, position?: Position, parentId?:string, initialSettings?: Record<string,string>, initialName?: string, initialResourceRefs?: Resource['resourceRefs'], initialFieldBindings?: Resource['fieldBindings'], afterAdd?: { onAdded: (id: string) => void; keepSelection?: boolean }) => {
  if (modeRef.current !== 'visual') { setErrorNotice('Switch to Architecture to add resources.'); return; }
  // Load the provider-schema form first so the resource starts with its required blocks.
  const target = hostGraphRef.current;
  void ensureTypes([(entry.blockKind === 'data' ? 'data.' : '') + entry.type]).catch(() => undefined).then(() => {
  if (target?.workspaceId !== hostGraphRef.current?.workspaceId || target?.architectureId !== hostGraphRef.current?.architectureId) { return; }
  const id = crypto.randomUUID();
  const bounds = document.querySelector('.canvas')?.getBoundingClientRect();
  const placed = position ?? (flow && bounds ? flow.screenToFlowPosition({ x: bounds.x+bounds.width/2, y:bounds.y+bounds.height/2 }) : { x:100,y:100 });
  const resource = catalogueResource(architecture, { id, entry, provider, position: placed, parentId, name: initialName, settings: initialSettings, resourceRefs: initialResourceRefs, fieldBindings: initialFieldBindings, hosted: !!hostSnapshot, regions: cloudRegions[provider === 'gcp' ? 'google' : provider], schemas: liveSchemasRef.current });
  if ('problem' in resource) { setErrorNotice(resource.problem); return; }
  dispatch({ type: 'add', resource });
  afterAdd?.onAdded(id);
  if (afterAdd?.keepSelection) { return; }
  setSelectedId(id); setOverview(false); setInspectorOpen(true); setInspectorCategory('resources'); setDetailTab('form');
  });
 },[flow,architecture,cloudRegions,hostSnapshot,setErrorNotice]);

 /** An existing cloud resource chosen in a form becomes a data source (added once) that the field references. */
 const chooseExistingCloudResource = useCallback((ownerId: string, target: FieldTarget, terraformType: string, row: AzureExistingResourceInfo, attribute: string) => {
  const owner = architecture.resources.find(item => item.id === ownerId);
  const osDisk = owner && target.kind === 'setting' && target.name === 'os_managed_disk_id' ? existingOsDiskPatch(owner) : undefined;
  // A field written in Terraform keeps its expression until it is taken out, and the expression would win over the reference.
  const extras = owner && withoutExtraFieldValue(owner, target);
  const bind = (resourceId: string) => { if (extras !== undefined) { dispatchLiveCanvasEdit({ type: 'update', id: ownerId, patch: { terraformExtras: extras ?? undefined } }); } if (osDisk) { dispatchLiveCanvasEdit({ type: 'update', id: ownerId, patch: osDisk }); } dispatchLiveCanvasEdit({ type: 'bindResourceRef', id: ownerId, target, refs: [{ resourceId, attribute }] }); };
  const found = findExistingDataSource(architecture, terraformType, row);
  if (found) { bind(found.id); setMessage('Using ' + row.name + ' (already read by data.' + terraformType + ').'); return; }
  void loadCatalogue('azure').then(snapshot => {
   const entry = snapshot.entries.find(item => item.type === terraformType);
   if (!entry) { setMessage('No ' + terraformType + ' data source in the provider catalogue.'); return; }
   addCatalogueResource({ ...entry, blockKind: 'data', fields: [] }, 'azure', undefined, undefined, existingDataSettings(row), existingDataLabel(row.name), undefined, undefined, { keepSelection: true, onAdded: id => { bind(id); setMessage('Added data.' + terraformType + ' for ' + row.name + ' and referenced it. Terraform reads it; it will not change or delete it.'); } });
  }).catch(() => setMessage('Unable to load the provider catalogue.'));
 }, [architecture, addCatalogueResource, dispatchLiveCanvasEdit]);

 useEffect(()=>{
  if (!directoryPick) return;
  setDirectoryPick(undefined);
  const graph=hostGraphRef.current;
  if(graph?.architectureId!==directoryPick.architectureId||graph.sourceRevision!==directoryPick.sourceRevision) return;
  const pick=directoryLookup(directoryPick.typeName,directoryPick.selector,directoryPick.version);
  if(pick) addCatalogueResource(pick.entry,'azure',undefined,undefined,pick.settings);
 },[directoryPick,addCatalogueResource]);

 /** A library policy becomes its resource (a definition, IAM policy, role or resource policy) with the policy filled in. */
 const addPolicy = useCallback((template: PolicyTemplate) => {
  if (modeRef.current !== 'visual') { setMessage('Switch to Architecture to add resources.'); return; }
  const provider: Provider = template.creates.startsWith('aws_') ? 'aws' : template.creates.startsWith('google_') ? 'gcp' : 'azure';
  void loadCatalogue(provider).then(snapshot => {
   const entry = snapshot.entries.find(item => item.type === template.creates);
   if (!entry) { setMessage(template.creates + ' is not in the provider catalogue.'); return; }
   const id = crypto.randomUUID();
   const bounds = document.querySelector('.canvas')?.getBoundingClientRect();
   const placed = flow && bounds ? flow.screenToFlowPosition({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }) : { x: 100, y: 100 };
   const settings = Object.fromEntries(entry.fields.filter(field => field.required && !['name', 'location', 'region'].includes(field.name)).map(field => [field.name, field.default === undefined ? '' : String(field.default)]));
   const taken = new Set(architecture.resources.map(item => item.name));
   let name = templateName(template); for (let index = 2; taken.has(name); index++) { name = templateName(template) + '_' + index; }
   const base: Resource = { id, kind: 'generic', catalogue: entry, provider, name, ...(hostSnapshot ? { sourceFile: newResourceFile(architecture, { kind: 'generic', provider, catalogue: entry }) } : {}), region: availableRegion(defaultRegionFor(architecture, provider), cloudRegions[provider === 'gcp' ? 'google' : provider]), settings, blocks: [], positions: { visual: placed, technical: placed } };
   const resource: Resource = { ...base, ...applyPolicy(base, templateAttribute(template), template.value, template) };
   dispatch({ type: 'add', resource });
   setSelectedId(id); setOverview(false); setInspectorOpen(true); setInspectorCategory('resources'); setDetailTab('form');
   setMessage('Added ' + template.title + ' as ' + template.creates + '.' + (template.creates === 'azurerm_policy_definition' ? ' Assign it to a resource group from its Links section.' : ''));
  }).catch(() => setMessage('Unable to load the provider catalogue.'));
 }, [flow, architecture, hostSnapshot, cloudRegions]);

 const createAssociation = useCallback((source: Resource, option: AssociationOption, target?: Resource) => {
  if (modeRef.current !== 'visual') { setMessage('Switch to Architecture to add resources.'); return; }
  void loadCatalogue(source.provider).then(snapshot => {
   const entry = snapshot.entries.find(item => item.type === option.type);
   if (!entry) { setMessage(option.type + ' is not in the provider catalogue.'); return; }
   const resource = buildAssociation(architecture, source, option, target, entry, crypto.randomUUID());
   dispatch({ type: 'add', resource });
   setSelectedId(resource.id); setInspectorOpen(true); setInspectorCategory('resources'); setDetailTab('form');
   setMessage('Added ' + option.label + (target ? ' joining ' + resourceTitle(source, architecture) + ' and ' + resourceTitle(target, architecture) : ' for ' + resourceTitle(source, architecture)));
  }).catch(() => setMessage('Unable to load the provider catalogue.'));
 }, [architecture]);

 function insertIdentityPattern(pattern:IdentityPattern,entries:CatalogueEntry[]) {
  if (modeRef.current!=='visual') {setMessage('Switch to Architecture to insert a pattern.');return;}
  const target=hostGraphRef.current;
  void ensureTypes(pattern.types).then(()=>{
   if(hostGraphRef.current!==target) return;
   const current=architectureRef.current;
   const bounds=document.querySelector('.canvas')?.getBoundingClientRect();
   const point=flow&&bounds?flow.screenToFlowPosition({x:bounds.x+bounds.width/2-150,y:bounds.y+bounds.height/2}):undefined;
   const incoming=patternResources(pattern,entries,current,point);
   dispatch({type:'mergeArchitecture',architecture:incoming});
   setSelectedId(incoming.resources[0].id); setOverview(false); setInspectorOpen(true); setDetailTab('form');
   setMessage('Added '+pattern.title+'. Review resources and required inputs before planning.');
  }).catch(()=>setMessage('Check the pattern provider definitions and try again.'));
 }
 function addTemplate(kind:'network'|'platform'|'workflow') {
  if (modeRef.current !== 'visual') { setErrorNotice('Switch to Architecture to add a template.'); return; }
  if(kind==='workflow'){
   const rect=document.querySelector('.canvas')?.getBoundingClientRect();
   const centre=flow&&rect?flow.screenToFlowPosition({x:rect.x+rect.width/2,y:rect.y+rect.height/2}):{x:200,y:200};
   const pattern=workflowTemplate({x:centre.x-500,y:centre.y-100},crypto.randomUUID());
   dispatch({type:'insert',architecture:pattern});setSelectedIds(pattern.items.map(item=>item.id));
   return;
  }
  const pattern=sampleArchitecture();
  const wanted=kind==='network' ? ['network','subnet'] : ['cluster','storage','monitor'];
  const ids=new Map([...pattern.resources,...pattern.items].map(item=>[item.id,crypto.randomUUID()]));
  const suffix=crypto.randomUUID().slice(0,4);
  const resources=pattern.resources.filter(resource=>wanted.includes(resource.id)).map(resource=>({...resource,id:ids.get(resource.id)!,parentId:resource.parentId&&wanted.includes(resource.parentId)?ids.get(resource.parentId):undefined,name:resource.name+'-'+suffix,positions:{visual:{x:resource.positions.visual.x,y:resource.positions.visual.y+1300},technical:{x:resource.positions.technical.x,y:resource.positions.technical.y+1300}}}));
  dispatch({type:'insert',architecture:{name:pattern.name,resources,items:[],connections:pattern.connections.filter(edge=>wanted.includes(endpointElementId(edge.source)??'')&&wanted.includes(endpointElementId(edge.target)??'')).map(edge=>({...edge,id:crypto.randomUUID(),source:remapEndpoint(edge.source,Object.fromEntries(ids),0)!,target:remapEndpoint(edge.target,Object.fromEntries(ids),0)!}))}});
  setSelectedId(resources[0].id); setOverview(true); setInspectorOpen(true);
 }

	/** Policy JSON opens beside the canvas in JSON Crack; saving that file updates the argument. */
	const visualizePolicy = hostBridge.isHosted ? (resourceId: string, attribute: string, title: string, value: Json) => {
		hostBridge.post({ type: 'openJsonGraph', title, content: JSON.stringify(value), nodeId: resourceId, attribute });
		setMessage('Opened ' + attribute + ' in JSON Crack. Save the JSON file to bring edits back.');
	} : undefined;

	/** Opens the components panel, asking the host for the list each time as another window may have changed it. */
	const openComponents = useCallback(() => {
		if (hostBridge.isHosted) { hostBridge.post({ type: 'requestComponents' }); }
		setShapesOpen(false); setPatternsOpen(false); setDetailTab('form'); setOverview(true); setLibraryOpen(true); setComponentsOpen(true);
	}, [hostBridge]);
	const changeLocalComponents = useCallback((change: (list: readonly Component[]) => readonly Component[]) => setComponents(previous => {
		const next = change(previous);
		if (!writeLocalComponents(next)) { setMessage('This browser has no room to keep the component.'); }
		return next;
	}), []);
	const saveComponent = useCallback((ids: string[]) => {
		const part = makeComponent(architectureRef.current, ids);
		if (!part) { setMessage('Select something to save as a component.'); return; }
		const name = componentName(part);
		openComponents();
		if (hostBridge.isHosted) { hostBridge.post({ type: 'componentSave', name, architecture: part }); } else {
			const id = crypto.randomUUID();
			changeLocalComponents(list => [...list, { id, name, createdAt: Date.now(), architecture: part }]); setNamingComponent(id);
		}
		setMessage('Saved as a component. Secret values and links to anything outside the selection are left out.');
	}, [hostBridge, openComponents, changeLocalComponents]);
	const insertComponent = (id: string, position?: Position) => {
		const component = components.find(item => item.id === id);
		if (!component || modeRef.current !== 'visual') { if (component) { setErrorNotice('Switch to Architecture to add a component.'); } return; }
		const pane = document.querySelector('.canvas-shell .react-flow')?.getBoundingClientRect();
		const middle = flow?.screenToFlowPosition(pane ? { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 } : { x: innerWidth / 2, y: innerHeight / 2 });
		const at = position ?? (middle && clearSpot(component.architecture, architectureRef.current, middle));
		if (!at) { return; }
		const { ids, command } = placeComponent(component.architecture, architectureRef.current, at, () => crypto.randomUUID());
		dispatch({ type: 'canvas', command }); setSelectedIds(ids);
	};

	/** Puts a ready-made drawing in the middle of the view, or at a point. */
	const placeDrawing = (drawing: Partial<Pick<Architecture, 'items' | 'connections' | 'terraform'>>, position?: Position) => {
		if (modeRef.current !== 'visual') { setErrorNotice('Switch to Architecture to add a drawing.'); return undefined; }
		const part: Architecture = { ...architectureRef.current, resources: [], variables: [], outputs: undefined, groups: [], layerOrder: undefined, dependencyStyles: undefined, views: undefined, items: drawing.items ?? [], connections: drawing.connections ?? [], terraform: drawing.terraform };
		const pane = document.querySelector('.canvas-shell .react-flow')?.getBoundingClientRect(); const middle = flow?.screenToFlowPosition(pane ? { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 } : { x: innerWidth / 2, y: innerHeight / 2 });
		const at = position ?? (middle && clearSpot(part, architectureRef.current, middle)); if (!at) { return undefined; }
		const { ids, command } = placeComponent(part, architectureRef.current, at, () => crypto.randomUUID()); dispatch({ type: 'canvas', command }); setSelectedIds(ids);
		return ids;
	};
	/** Draws a draw.io file. Returns what is wrong with it, or nothing when it was added. */
	const addDrawio = async (text: string, position?: Position): Promise<string | undefined> => {
		if (modeRef.current !== 'visual') { return 'Switch to Architecture to add a drawing.'; }
		const icons = await loadIconLibrary().then(index => index.icons, () => []);
		const read = await drawingFromDrawio(text, () => crypto.randomUUID(), iconMatcher(icons)); if ('problem' in read) { return read.problem; }
		const pictures = (items: readonly BoardItem[]) => items.reduce((total, item) => total + (isOwnShape(item.icon) ? item.icon.length : 0), 0);
		if (pictures(architectureRef.current.items) + pictures(read.drawing.items) > ownShapesLimit) { return 'The pictures in that draw.io file are too large for this design.'; }
		if (!placeDrawing(read.drawing, position)) { return 'Switch to Architecture to add a drawing.'; }
		setMessage(`Added ${read.drawing.items.length} elements and ${read.drawing.connections.length} lines from draw.io${read.pages > 1 ? `, ${read.pages} pages side by side` : ''}. This is a drawing, so Terraform does not change.${read.plain ? ` ${read.plain} ${read.plain === 1 ? 'picture has' : 'pictures have'} no match here and ${read.plain === 1 ? 'is' : 'are'} shown as ${read.plain === 1 ? 'a plain shape' : 'plain shapes'}.` : ''}`);
		return undefined;
	};
	/** Draws the tables of some SQL, DBML or Mermaid. Returns what is wrong with it, or nothing when they were added. */
	const addSchema = (text: string, position?: Position): string | undefined => {
		const made = drawSchemaText(text, { x: 0, y: 0 }, () => crypto.randomUUID()); if (!made) { return 'No tables were found. Use SQL with CREATE TABLE, DBML or a Mermaid erDiagram.'; }
		// Tables that would cover something go beside it instead.
		const free = position && clearSpot({ ...architectureRef.current, resources: [], groups: [], ...made.drawing }, architectureRef.current, position); if (!placeDrawing(made.drawing, free === position ? position : undefined)) { return 'Switch to Architecture to add a drawing.'; }
		setMessage(`Added ${schemaSize(made.tables, made.relations)}. Click a column to change it, or drag its dot to relate two tables.${made.notes.length ? ' ' + made.notes[0] : ''}`); return undefined;
	};
	/** Draws draw.io, Mermaid, SQL, DBML or SVG text. Returns what is wrong with it, or nothing when it was added. */
	const addDrawingText = (text: string, position?: Position): string | undefined | Promise<string | undefined> => {
		if (isDrawio(text)) { return addDrawio(text, position); }
		if (/^\s*(?:<\?xml|<!DOCTYPE|<!--|<svg\b)/i.test(text)) {
			const shape = ownShape(text); if ('problem' in shape) { return shape.problem; }
			if (architectureRef.current.items.reduce((total, item) => total + (isOwnShape(item.icon) ? item.icon.length : 0), shape.icon.length) > ownShapesLimit) { return 'This design already holds as many uploaded shapes as it can.'; }
			const at = { x: 0, y: 0 }; const { icon, width, height } = shape;
			return placeDrawing({ items: [{ id: 'shape', kind: 'icon', icon, text: '', width, height, positions: { visual: at, technical: at }, members: [] }] }, position) ? undefined : 'Switch to Architecture to add a drawing.';
		}
		if (schemaKind(text)) { return addSchema(text, position); }
		const drawing = isMermaid(text) ? diagramFromMermaid(text, { x: 0, y: 0 }, () => crypto.randomUUID()) : undefined;
		if (!drawing) { return 'Only Mermaid flowcharts (starting with flowchart or graph), mindmaps, kanban boards and erDiagrams, and database tables in SQL or DBML can be drawn.'; }
		return placeDrawing(drawing, position) ? undefined : 'Switch to Architecture to add a drawing.';
	};
	/** Pasted Terraform joins the saved .tf files; the host shows what changes and asks first. */
	const canAddTerraform = hostBridge.isHosted && !!hostSnapshot && !isLinkedRepository;
	const addTerraform = async (text: string): Promise<boolean> => {
		const snapshot = hostGraphRef.current; if (!snapshot) { return false; }
		setMessage('Checking the Terraform…');
		return showAdded(snapshot, await requestAddTerraform(hostBridge, snapshot.sourceRevision, text));
	};
	const readFromCloud = async (request: CloudImportRequest): Promise<CloudImportAnswer> => {
		const snapshot = hostGraphRef.current;
		return snapshot ? requestCloudImport(hostBridge, snapshot.sourceRevision, request) : { ok: false, message: 'Open an architecture first.' };
	};
	const addFromCloud = async (reviewId: string): Promise<AddedTerraform> => {
		const snapshot = hostGraphRef.current; if (!snapshot) { return { ok: false, message: 'Open an architecture first.' }; }
		const result = await requestAddCloudImport(hostBridge, snapshot.sourceRevision, reviewId);
		showAdded(snapshot, result);
		return result;
	};
	const showAdded = (snapshot: { readonly architectureId: string }, result: AddedTerraform): boolean => {
		setMessage(result.message);
		if (result.ok && result.addresses?.length) { pendingAdded.current = { architectureId: snapshot.architectureId, addresses: new Set(result.addresses), since: Date.now() }; setPendingLayoutTick(tick => tick + 1); }
		return result.ok;
	};
	/** Terraform pasted into a quick sketch: drawn, with its code kept until the sketch becomes a project. */
	const canSketchTerraform = hostBridge.isHosted && !hostSnapshot && drawing;
	const addSketchTerraform = async (text: string): Promise<boolean> => {
		const kept = terraformForSketch(text); if ('problem' in kept) { setMessage(kept.problem); return false; }
		const clouds = (['azure', 'aws', 'gcp'] as const).filter(cloud => new RegExp(`"${{ azure: 'az', aws: 'aws_', gcp: 'google_' }[cloud]}`).test(text));
		const catalogues = Object.fromEntries(await Promise.all(clouds.map(async cloud => [cloud, await loadCatalogue(cloud).then(snapshot => snapshot.entries, () => [])] as const)));
		const drawn = drawTerraform(kept.text, catalogues, () => crypto.randomUUID());
		if (!drawn) { dispatch({ type: 'applyContent', architecture: { ...architectureRef.current, terraform: [...architectureRef.current.terraform ?? [], kept.text] }, label: 'Added Terraform' }); }
		else if (!placeDrawing({ ...drawn, terraform: [kept.text] })) { return false; }
		setMessage(`Added ${kept.resources ? `${kept.resources} Terraform ${kept.resources === 1 ? 'block' : 'blocks'}` : 'the Terraform'} to this sketch. Make it a project to turn ${kept.resources === 1 ? 'it' : 'them'} into real .tf files.${kept.secrets ? ` ${kept.secrets} secret ${kept.secrets === 1 ? 'value was' : 'values were'} left out and ${kept.secrets === 1 ? 'is' : 'are'} now a variable.` : ''}`);
		return true;
	};
	/** Turns cloud-neutral blocks into resources of one cloud, in one step. */
	const makeReal = (ids: string[], provider: Provider) => {
		const target = hostGraphRef.current?.architectureId; const found = blocksIn(architectureRef.current, ids);
		void loadCatalogue(provider).then(async snapshot => {
			// The provider's forms come first, so that each resource starts with its required blocks.
			await ensureTypes([...new Set(found.map(item => blocks[item.block!].types[provider]))]).catch(() => undefined); if (hostGraphRef.current?.architectureId !== target) { return; }
			const listed = paletteEntries(provider, snapshot.entries); const { resources, left } = realBlocks(architectureRef.current, ids, provider, { hosted: !!hostSnapshot, regions: cloudRegions[provider === 'gcp' ? 'google' : provider], schemas: liveSchemasRef.current, entry: type => snapshot.entries.find(entry => entry.type === type) ?? listed.find(entry => entry.type === type) });
			if (resources.length) { dispatch({ type: 'makeReal', resources }); setSelectedIds(resources.map(item => item.id)); }
			setMessage((resources.length ? `${resources.length === 1 ? resources[0].name + ' is' : resources.length + ' blocks are'} now real in ${providerNames[provider]}. Check the settings before you deploy.` : 'Nothing was changed.') + (left.length ? ' Could not be made real: ' + left.join(', ') + '.' : ''));
		}).catch(() => setMessage('Unable to load the provider catalogue.'));
	};
	/** Something ready made from the drawers: `card:adr`, `block:network` or `pattern:zero-trust`. */
	const addReady = (ready: string, position?: Position) => {
		const [group, id] = ready.split(':'); const makeId = () => crypto.randomUUID();
		if (group === 'card' && Object.hasOwn(docKinds, id)) { placeDrawing({ items: [docCard(id as DocKind, makeId(), { x: 0, y: 0 })] }, position); }
		else if (group === 'block' && isBlockId(id)) { placeDrawing({ items: [blockItem(id, makeId(), { x: 0, y: 0 })] }, position); }
		else if (group === 'pattern' || group === 'diagram') { const drawing = group === 'diagram' ? diagramDrawing(id, makeId) : patternDrawing(id, makeId); if (drawing) { placeDrawing(drawing, position); } }
	};
	const [schemaOpen, setSchemaOpen] = useState<{ only?: readonly string[] }>();
	const openPage = useCallback((id: string) => { setCommentId(''); setDocId(id); }, []);
	const openPatterns = useCallback(() => { setShapesOpen(false); setComponentsOpen(false); setLibraryOpen(true); setDiagramsPicked(false); setPatternsOpen(true); }, []);
	const openDiagrams = useCallback(() => { openPatterns(); setDiagramsPicked(true); }, [openPatterns]);
	const showOnCanvas = (id: string) => { setSelectedIds([id]); void flow?.fitView({ nodes: [{ id }], padding: 0.4, maxZoom: 1.2, duration: 240 }); };
	/** A tag of the chat: a line has no box of its own, so its two ends are shown. */
	const showInChat = (id: string) => {
		const line = architecture.connections.find(item => item.id === id); if (!line) { showOnCanvas(id); return; }
		const ends = [line.source, line.target].flatMap(end => endpointElementId(end) ?? []); void flow?.fitView({ nodes: ends.map(end => ({ id: end })), padding: 0.4, maxZoom: 1.2, duration: 240 });
	};
	const linkable = useMemo(() => docId || commentId ? pageElements(architecture) : [], [architecture, docId, commentId]);
	const hasBoard = architecture.items.some(item => item.kanban);
	const kanbanHost = useMemo((): KanbanHost => {
		const elements = hasBoard ? pageElements(architecture).filter(element => !architecture.items.some(item => item.id === element.id && item.kanban)) : [];
		return {
			elements, tag: label => resolveTag(architecture.items, label), toCanvas: at => flow?.screenToFlowPosition(at),
			show: id => { setSelectedIds([id]); void flow?.fitView({ nodes: [{ id }], padding: 0.4, maxZoom: 1.2, duration: 240 }); },
			problems: hasBoard ? architecture.resources.flatMap(resource => { const own = findings.filter(item => item.resourceId === resource.id && item.severity === 'error'); const element = elements.find(item => item.id === resource.id); return own.length && element ? [{ ref: element.ref, title: element.title, message: own[0].message + (own.length > 1 ? ` (and ${own.length - 1} more)` : '') }] : []; }) : []
		};
	}, [hasBoard, architecture, findings, flow]);
	const hasTables = architecture.items.some(item => item.table);
	const [wantedTable, setWantedTable] = useState<{ table: string; column?: string; ask: number }>(); const pickedTable = selectedItem?.table && !selectedItem.canvasLocked ? selectedItem.id : undefined;
	const formOf = inspectorOpen && !overview && detailTab === 'form' && inspectorCategory === 'resources' ? pickedTable : undefined;
	/** Opens the table in the side panel, and keeps it in view when that panel comes up over it. */
	const openTableForm = (id: string, column?: string) => {
		setSelectedIds([id]); setOverview(false); setInspectorOpen(true); setInspectorCategory('resources'); setDetailTab('form'); setWantedTable(now => ({ table: id, column, ask: (now?.ask ?? 0) + 1 }));
		setTimeout(() => {
			const canvas = document.querySelector('main.canvas')?.getBoundingClientRect(); const box = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect(); if (!flow || !canvas) { return; }
			if (!box || box.right < canvas.left || box.bottom < canvas.top || box.top > canvas.bottom || box.left > canvas.right + 700) { showOnCanvas(id); return; }
			const left = canvas.left + 64; const by = box.right > canvas.right - 12 ? Math.max(canvas.right - 12 - box.right, left - box.left) : box.left < left ? Math.min(left - box.left, Math.max(0, canvas.right - 12 - box.right)) : 0; if (by) { const { x, y, zoom } = flow.getViewport(); void flow.setViewport({ x: x + by, y, zoom }, { duration: 200 }); }
		}, 60);
	};
	// The side panel follows the canvas: a table that is clicked shows its form, unless the panel is on another subject.
	useEffect(() => { if (pickedTable && inspectorCategory === 'resources' && (detailTab === 'form' || detailTab === 'code')) { setOverview(false); setDetailTab('form'); } }, [pickedTable]);
	const tables = useMemo(() => hasTables ? tableHost(architecture, { select: id => setSelectedIds([id]), openText: only => setSchemaOpen({ only }), openForm: openTableForm, wanted: wantedTable, formOf, newTable: () => {
		const names = architectureRef.current.items.flatMap(item => item.table ? [{ name: item.text }] : []); const placed = placeDrawing({ items: [tableItem(freeName('new_table', names), { columns: [{ id: 'id', name: 'id', type: 'integer', pk: true, auto: true }] }, 'table', { x: 0, y: 0 })] }); if (placed) { openTableForm(placed[0]); }
	} }) : undefined, [hasTables, architecture.items, architecture.connections, wantedTable, formOf, flow]);
	const mentions = useMemo(() => { const element = docId && (architecture.resources.find(item => item.id === docId) ?? architecture.items.find(item => item.id === docId)); return element ? pageBacklinks(architecture).get(pageRef(element)) ?? [] : []; }, [architecture, docId]);
	const newPage = (kind: DocKind) => { const placed = placeDrawing({ items: [docCard(kind, 'page', { x: 0, y: 0 }, kind === 'note' ? 'New page' : undefined)] }); return placed ? placed[0] : undefined; };
	/** Writes one page out of the selection and puts it beside what it came from, which stays as it is. */
	const makePage = (ids: string[]) => {
		const page = pageFrom(architecture, ids); if (!page) { setMessage('Select notes, topics or resources to make a page from.'); return; }
		const card = docCard('note', 'page', { x: 0, y: 0 }, page.title, page.body); const chosen = componentBoxes(architecture).filter(box => ids.includes(box.id)); const box = resizeBounds(chosen);
		const at = box && clearSpot({ ...architecture, resources: [], connections: [], groups: [], items: [card] }, architecture, { x: box.x + box.width + 48 + card.width / 2, y: box.y + card.height / 2 });
		const placed = placeDrawing({ items: [card] }, at); if (placed) { setDocId(placed[0]); setMessage(`Made a page from ${ids.length === 1 ? 'the selected element' : ids.length + ' elements'}. They stay on the canvas.`); }
	};
	/** A part of a page as a card of its own beside it. */
	const splitPageCard = async (from: string, title: string, body: string) => {
		const card = docCard('note', 'page', { x: 0, y: 0 }, title, body); const box = componentBoxes(architecture).find(item => item.id === from);
		const at = box && clearSpot({ ...architecture, resources: [], connections: [], groups: [], items: [card] }, architecture, { x: box.x + box.width + 48 + card.width / 2, y: box.y + card.height / 2 }); const placed = placeDrawing({ items: [card] }, at)?.[0]; if (placed) { setMessage(`“${title}” is a card of its own now, beside the page it came from.`); } return placed;
	};
	const drawText = (text: string) => { void Promise.resolve(addDrawingText(text)).then(wrong => { if (wrong) { setMessage(wrong); } }); };
	/** Saves text the person asked for: through the desktop's save dialog, or as a browser download. */
	const saveTextFile = (format: 'markdown' | 'html' | 'schema', name: string, text: string) => {
		if (hostBridge.isHosted) { hostBridge.post({ type: 'exportArtifact', format, suggestedFileName: name, content: text, encoding: 'utf8' }); return; }
		const url = URL.createObjectURL(new Blob([text], { type: format === 'html' ? 'text/html' : format === 'schema' ? 'text/plain' : 'text/markdown' })); const link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
	};
	const saveSchema = (language: SchemaLanguage, text: string) => saveTextFile('schema', sanitizeDraftTfFileName(architecture.name).replace(/\.tf$/, language === 'dbml' ? '.dbml' : language === 'mermaid' ? '.mmd' : '.sql'), text);
	const viewMiddle = () => { const pane = document.querySelector('.canvas-shell .react-flow')?.getBoundingClientRect(); return flow?.screenToFlowPosition(pane ? { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 } : { x: innerWidth / 2, y: innerHeight / 2 }) ?? { x: 0, y: 0 }; };
	const receiveDocument = (text: string) => { if (isPackedDocument(text)) { setReceived(text); } else { setMessage('That is not an encrypted CloudForge document.'); } };
	const addPackedPages = (document: PackedDocument) => { void import('./packedPages.ts').then(({ packedCards }) => { if (!placeDrawing({ items: packedCards(document, () => crypto.randomUUID()) })) { return; } setReceived(''); setDocumentOpen(false); setMessage(`Added ${document.pages.length === 1 ? 'the page' : document.pages.length + ' pages'} of “${document.title}” as documentation cards.`); }); };
	const pickProjectPage = useMemo(() => hostBridge.isHosted && assistantScope ? () => hostBridge.post({ type: 'canvasPagePick' }) : undefined, [hostBridge, assistantScope]);
	const keepPage = (page: ProjectPage, element: string) => hostBridge.post({ type: 'keepPage', page, ...(hostSnapshot ? { element } : {}) });
	pageNews.current = news => {
		if (news.type === 'canvasPagePicked') { const { page } = news; const [text] = projectPages.hear([page]); if (text) { const placed = placeDrawing({ items: [docCard(text.kind, 'page', { x: 0, y: 0 }, page.state === 'here' ? page.title : '', text.body, text.to ?? text.file)] }); if (placed) { setSelectedIds(placed); } } return; }
		if (news.type === 'canvasPageKept') { const element = canvasElements(architecture).find(item => item.id === news.element); if (element) { dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, doc: { kind: element.doc?.kind ?? 'note', body: element.doc?.body ?? news.body, file: news.path } } }); setMessage('This is a project page now. The canvas shows it, and Documents lists it.'); } return; }
		const id = findElement(architecture, news.ref); const element = canvasElements(architecture).find(item => item.id === id); if (!element) { setMessage('That note is no longer on this canvas.'); return; }
		setDocumentOpen(false); showOnCanvas(element.id); setDocId(element.id);
		if (news.keep && element.doc && !element.doc.file) { const resource = 'provider' in element ? element : undefined; keepPage(projectPage(element.doc.kind, (resource ? resourceTitle(resource, architecture) : (element as BoardItem).text.trim().split('\n')[0]) || 'Untitled', element.doc.body, resource && resourceIdentity(resource)), element.id); }
	};
	/** A link on a project page to another page or a file. Everything else is on this canvas. */
	const openPageLink = (ref: string, file?: string) => { const { kind, target } = editorRef(ref); if (kind === 'resource' || !hostBridge.isHosted) { return false; } hostBridge.post({ type: 'canvasPageOpen', ...(file ? { path: file } : {}), ...(kind === 'wiki' || kind === 'embed' ? { name: target } : { link: target }) }); return true; };
	const openElement = (ref: string) => { if (openPageLink(ref, documented?.doc?.file)) { return; } const id = findElement(architecture, ref); if (!id) { setMessage('That element is no longer in this design.'); return; } setDocumentOpen(false); showOnCanvas(id); };
	const documented = docId ? architecture.resources.find(item => item.id === docId) ?? architecture.items.find(item => item.id === docId) : undefined;
	const discussed = commentId && hostBridge.isHosted ? architecture.resources.find(item => item.id === commentId) ?? architecture.items.find(item => item.id === commentId) : undefined;
	// The panel does not hide the element it is about: the canvas slides aside when it would.
	useEffect(() => {
		const panel = document.querySelector('.comment-panel')?.getBoundingClientRect(); const node = commentId && document.querySelector(`.react-flow__node[data-id="${CSS.escape(commentId)}"]`)?.getBoundingClientRect(); if (!panel || !node || !flow) { return; }
		const over = Math.min(node.right, node.left + 200) + 40 - panel.left; if (over > 0) { const view = flow.getViewport(); void flow.setViewport({ ...view, x: view.x - over }, { duration: 200 }); }
	}, [commentId, flow]);
	const editSetup = useMemo(() => ({ makeId: () => crypto.randomUUID(), hosted: !!hostSnapshot, schemas: liveSchemas, regions: (provider: Provider) => { const source = cloudRegions[provider === 'gcp' ? 'google' : provider]; return { names: source?.regions.length ? source.regions.map(region => region.name) : providerRegions[provider], source }; } }), [hostSnapshot, liveSchemas, cloudRegions]);
	const askModel = (ask: { target: string; text: string; prompt?: string; id?: string; again?: boolean }) => {
		if (asking) { return; }
		const requestId = ++askCount.current; const { again, ...sent } = ask; setAnswered(undefined);
		setAsking({ requestId, target: ask.target, text: ask.text || answered?.text || '', again: !!again, question: !!ask.prompt }); hostBridge.post({ type: 'canvasAsk', requestId, ...sent });
	};
	/** A new question is about its own elements only. Continuing in the chat adds them to what is tagged there. */
	const tagInChat = (ids: readonly string[], alone: boolean) => {
		const all = [...new Set([...alone ? [] : chatIds, ...ids])];
		if (all.length > MAX_CANVAS_TAGS) { setMessage(`The AI chat takes ${MAX_CANVAS_TAGS} elements at a time. The first ${MAX_CANVAS_TAGS} are tagged.`); }
		setChatIds(all.slice(0, MAX_CANVAS_TAGS));
	};
	const askAi: AskAiHost | undefined = hostBridge.isHosted && hostSnapshot ? {
		ask: (ids, text, send) => { tagInChat(askable(architecture, ids), send); setChatAsk({ text, send }); setAssistantOpen(true); },
		problems: ids => findings.filter(item => item.severity === 'error' && item.resourceId && ids.includes(item.resourceId)).map(item => item.message)
	} : undefined;
	const pageHelp = (id: string, title: string): PageHelp | undefined => askAi && { ask: (question, signal) => pageAsks.ask(title, question, signal), chat: (text, task) => askAi.ask([id], text.trim() ? `${text.trim().slice(0, 6000).split('\n').map(line => '> ' + line).join('\n')}\n\n${task}` : task, false) };
	// The chat asks about its own change while it is open here.
	const waitingAsks = changeAsks && hostSnapshot && changeAsks.workspaceId === hostSnapshot.workspaceId && changeAsks.architectureId === hostSnapshot.architectureId ? changeAsks.changes.filter(change => !(change.chat && assistantOpen)) : [];
	const chatTags = assistantOpen ? askable(architecture, chatIds).map(id => ({ id, tag: canvasTag(architecture, id) })) : [];
	const chatOffered = assistantOpen && mode === 'visual' ? askable(architecture, selectedIds).filter(id => !chatIds.includes(id)).slice(0, MAX_CANVAS_TAGS).map(id => ({ id, tag: canvasTag(architecture, id) })) : [];
	const applyModelEdits = (result: EditResult, id: string) => {
		dispatchLiveCanvasEdit({ type: 'applyContent', architecture: result.architecture, label: 'AI: ' + (result.lines.length === 1 ? result.lines[0].text.slice(0, 80) : result.lines.length + ' changes') });
		setSelectedIds([...result.touched]); hostBridge.post({ type: 'canvasComment', action: 'applied', id }); setMessage(result.lines.length + (result.lines.length === 1 ? ' change' : ' changes') + ' applied. Ctrl+Z takes it back.');
	};
	agentCall.current = (call, waited = 0) => {
		const answer = (value: Readonly<Record<string, unknown>>) => hostBridge.post({ type: 'agentCanvasAnswer', requestId: call.requestId, answer: value });
		// A person who is moving something finishes first.
		if (call.request.op === 'edit' && document.querySelector('.react-flow__node.dragging')) {
			if (waited < 40) { setTimeout(() => agentCall.current?.(call, waited + 1), 150); } else { answer({ applied: false, reason: 'The person is moving something on the canvas now. Look again and retry.' }); }
			return;
		}
		const vp = flow?.getViewport();
		const surface = document.querySelector('.react-flow')?.getBoundingClientRect();
		const viewport = vp && surface && vp.zoom > 0 && surface.width > 0 && surface.height > 0
			? { x: -vp.x / vp.zoom, y: -vp.y / vp.zoom, width: surface.width / vp.zoom, height: surface.height / vp.zoom, zoom: vp.zoom }
			: undefined;
		const result = agentOnCanvas(architectureRef.current, call, editSetup, agentMarks, selectedIds, viewport);
		if (result.architecture) { pendingAddActorRef.current = call.agent; dispatch({ type: 'applyContent', architecture: result.architecture, label: `${call.agent}: ${result.note}` }); setMessage(`${call.agent}: ${result.note}.`, { canUndo: true }); }
		if (result.touched?.length) { const design = result.architecture ?? architectureRef.current; const at = result.touched.map(id => agentRef(design, id)); setAgentDrew(drew => ({ ...drew, [call.agent]: { at, since: knownPlayers.find(player => player.agent === call.agent)?.at.join() ?? '' } })); }
		// The person asked for this drawing, so bring it into view without jumping when it is already visible.
		if (result.architecture && call.request.show === true) { const shown = new Set(result.touched); setSelectedIds([...shown]); showPart(flow, result.architecture, shown); }
		answer(result.answer);
	};
	// The changes of a large design need the whole width, so the side panels step aside and come back afterwards.
	const panelsBefore = useRef<{ library: boolean; inspector: boolean }>(undefined);
	useEffect(() => {
		if (!hostBridge.isHosted) { return; }
		if (changesShown) {
			panelsBefore.current = { library: libraryOpen, inspector: inspectorOpen };
			setLibraryOpen(false); setInspectorOpen(false);
		} else if (panelsBefore.current) {
			setLibraryOpen(panelsBefore.current.library); setInspectorOpen(panelsBefore.current.inspector);
			panelsBefore.current = undefined;
		}
	}, [changesShown]);
	const graphChanges = useMemo((): GraphChanges | undefined => {
		if (!hostBridge.isHosted || !hostSnapshot) { return undefined; }
		const outdated = !comparedChanges ? undefined : canvasDirty ? 'unsaved' : comparedChanges.sourceRevision && comparedChanges.sourceRevision !== hostSnapshot.sourceRevision ? 'saved' : undefined;
		return {
			report: comparedChanges, outdated,
			busy: cloudDrift?.stage === 'checking' ? 'cloud' : planning ? 'files' : undefined,
			problem: cloudDrift?.stage === 'failed' ? cloudDrift.message : undefined,
			onCompare: checkCloud, onPreview: runHostEnginePlan,
			onOpenCloud: (address, page) => hostBridge.post({ type: 'openCloudResource', address, page }),
			renderDecision: (resource, setting) => <CloudDecision resource={resource} setting={setting} architecture={architecture} schemas={liveSchemas} dispatch={dispatch} onEdit={openResource}/>,
			renderDeleted: resource => <CloudDeletion resource={resource} architecture={architecture} dispatch={dispatch}/>,
		};
	}, [hostBridge, hostSnapshot, comparedChanges, canvasDirty, cloudDrift, planning, checkCloud, runHostEnginePlan, architecture, liveSchemas, dispatch]);
	const canvasShown = mode === 'visual' && !centreShown && !(startContext && !drawing);
	const quickAdd = () => { const canvas = document.querySelector<HTMLElement>('main.canvas'); canvas?.focus(); canvas?.querySelector<HTMLButtonElement>('.canvas-tools [aria-label="Quick add"]')?.click(); };
	/** What the bar and the chat can put on the canvas without AI. */
	const withoutAi = { design: architecture, provider: quickAddDefaultProvider(architecture.resources.map(item => item.provider)), onDraw: (part: Parameters<typeof placeDrawing>[0]) => { placeDrawing(part); }, sketch: canSketchTerraform, onAddTerraform: canAddTerraform ? addTerraform : canSketchTerraform ? addSketchTerraform : undefined };
	/** Opens the code of what an agent changed: a block, a variable or an output. */
	// The files are here: what an agent holds may have changed with them. Unsaved work of the person is not in the baseline.
	useEffect(() => { setAgentEdits(edits => followEdits(edits, agentMarks, hostBaseline ?? architectureRef.current)); }, [agentMarks, hostBaseline]);
	useEffect(() => { setAgentEdits([]); }, [hostSnapshot?.architectureId]);
	/** Brings a variable or an output into view, after its panel is drawn. */
	const showRow = (address: string) => requestAnimationFrame(() => requestAnimationFrame(() => {
		const row = document.querySelector<HTMLElement>(`[data-address="${CSS.escape(address)}"]`);
		row?.scrollIntoView({ block: 'center' });
		row?.focus({ preventScroll: true });
	}));
	const showAgentChange = (address: string) => {
		setInspectorOpen(true);
		if (/^(?:var|output)\./.test(address)) { setInspectorCategory(address.startsWith('var.') ? 'variables' : 'outputs'); setDetailTab('form'); showRow(address); return; }
		const resource = architecture.resources.find(item => agentRef(architecture, item.id) === address);
		if (resource) { setSelectedId(resource.id); setInspectorCategory('resources'); setOverview(false); setDetailTab('code'); }
	};
	const addLanes = (direction: 'rows' | 'columns') => { const at = { x: 0, y: 0 }; placeDrawing({ items: [{ id: 'lanes', kind: 'frame', text: 'Swimlanes', ...newSwimlanes(direction), positions: { visual: at, technical: at }, members: [] }] }); };

	const addItem = useCallback((kind: BoardItem['kind'], position: Position, caption?:string, shape?: ShapeId, icon?: string, slide?: boolean) => {
		if (modeRef.current !== 'visual') { setErrorNotice('Switch to Architecture to add a drawing.'); return undefined; }
		if (kind === 'icon' && !isLibraryIconPath(icon)) { setErrorNotice('That icon cannot be added to the canvas.'); return undefined; }
		const id = crypto.randomUUID();
		// Notes, text and shapes start empty like Miro; the canvas opens the text editor on notes and text.
		const text = { frame: 'New section', note: '', text: '', shape: '', ink: '', icon: '' }[kind];
		// Icons sit centred on the drop point like resource nodes, at resource-icon size.
		const size = slide ? slideFrameSize : kind === 'frame' ? { width: 600, height: 380 } : kind === 'icon' ? { width: 72, height: 72 } : kind === 'shape' ? shapeSize(shape) : { width: 220, height: 140 };
		const at = kind === 'icon' ? { x: position.x - size.width / 2, y: position.y - size.height / 2 } : position;
		dispatch({ type: 'addItem', item: {
			id, kind, shape, ...(slide ? { slide: true as const } : {}), ...(kind === 'icon' ? { icon } : {}), text: kind === 'shape' ? text : caption ?? text, ...(kind === 'frame' && scopeForCaption(caption) ? { scope: scopeForCaption(caption) } : {}), positions: { visual: at, technical: at },
			...(kind === 'shape' ? newShapeColours(shape, storedShapeLook()) : {}), ...size, members: []
		} });
		setSelectedId(id);
		setOverview(false); setInspectorCategory('resources'); setDetailTab('form');
		return id;
	}, []);

	useEffect(() => {
		if (!pendingModule || !hostSnapshot) { return; }
		setPendingModule(undefined);
		if (pendingModule.architectureId !== hostSnapshot.architectureId) { setMessage('The active architecture changed. Choose the module again.'); return; }
		importModule(pendingModule.reference, { provider: pendingModule.reference.provider });
	}, [pendingModule, hostSnapshot]);

	function importModule(reference: ModuleReference, request = moduleRequest) {
		if (architecture.resources.some(r => r.kind === 'module' && (r.terraformName ?? r.name) === reference.name)) {
			setMessage('This module name is already in use. Choose another name.'); return;
		}
		if (!request || modeRef.current !== 'visual' || isLinkedRepository) { setMessage('Open an editable architecture to add modules.'); return; }
		const moduleProvider = reference.provider;
		const id = crypto.randomUUID();
		const bounds = document.querySelector('.canvas')?.getBoundingClientRect();
		const position = request.position ?? (flow && bounds ? flow.screenToFlowPosition({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }) : { x: 100, y: 100 });
		dispatch({ type: 'add', resource: {
			id, kind: 'module', provider: moduleProvider, name: reference.name, region: availableRegion(defaultRegionFor(architecture, moduleProvider), cloudRegions[moduleProvider === 'gcp' ? 'google' : moduleProvider]),
			terraformName: reference.name,
			...(hostSnapshot ? { sourceFile: newResourceFile(architecture, { kind: 'module', provider: moduleProvider }) } : {}),
			settings: { Source: reference.source, 'Source type': reference.sourceKind, Version: reference.version },
			blocks: [], positions: { visual: position, technical: position }
		} });
		openResource(id);
		setModuleProvider(undefined);
		setMessage('Module added. CloudForge skips engine checks for designs with modules.');
	}

	function exportSample() {
		const blob = new Blob([JSON.stringify(exportableArchitecture(architecture), null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = 'cloudforge-sample.architecture.json';
		anchor.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		setMessage('Exported sample architecture JSON');
	}

	const statusText = notice?.text ?? '';
	// Per-resource prices are not shown in the inspector (Dale, 14 Dec).
	const selectedEstimate: ReturnType<typeof catalogueEstimate> | undefined = undefined;
	const saveRows = hostBridge.isHosted && hostSnapshot ? autoSaveFeedback(autoCodeSave, autoSaveOutcome?.scopeKey === autoSaveScopeKey(hostSnapshot) ? autoSaveOutcome : undefined, {
		hasConflicts: pendingConflicts.length > 0,
		dirtyFiles: liveProjection.dirtyFiles,
		invalidFiles: liveProjection.invalidFiles.map(entry => entry.relativePath),
		reviewing: saveDialogOpen || saveAllOpen,
	}) : [];
	const saveAnyway = (fileName: string) => {
		const scopeKey = autoSaveScopeKey(hostGraphRef.current);
		if (!scopeKey) { return; }
		setAutoSaveOutcome(undefined);
		updateAutoCodeSave(enqueueAutoSave(autoCodeSaveRef.current, { fileName, scopeKey }));
		startAutoCodeSave();
	};
	const savingTerraform = saving || saveRows.some(row => row.state === 'saving');
	const attention = saveRows.filter(needsSaveAttention);
	const saveFeedback = <>
		{workspaceOpen && <DialogSaveLine saving={savingTerraform}/>}
		{attention.length > 0 && <ul className="studio-live-save" aria-label="Terraform live save" aria-live="polite">
		{attention.map(row => <li key={row.fileName}>
			<strong>{row.review ? 'Review changes to' : row.state === 'waiting' ? 'Waiting for' : 'Save paused'} <span>{row.fileName}</span></strong>
			{row.detail && <span>{row.detail}</span>}
			{row.reason === 'conflicts' && <button type="button" className="quiet-button" onClick={() => setConflictDialogOpen(true)}>Review conflicts</button>}
			{hostSnapshot && (row.reason === 'dirty-buffer' || row.reason === 'invalid-buffer') && <button type="button" className="quiet-button" onClick={() => hostBridge.post({ type: 'openSourceLocation', fileName: row.fileName, sourceRevision: hostSnapshot.sourceRevision })}>Open editor file</button>}
			{row.state === 'error' && autoSaveOutcome?.blocker && autoSaveOutcome.fileName === row.fileName && <button type="button" className="quiet-button" onClick={() => revealIssue(autoSaveOutcome.blocker!)}>Show field</button>}
			{row.state === 'error' && autoSaveOutcome?.blocker && autoSaveOutcome.fileName === row.fileName && <button type="button" className="quiet-button" title="Writes the edit as it is. The problem stays in Issues" onClick={() => saveAnyway(row.fileName)}>Save anyway</button>}
			{(row.state === 'error' || row.review) && <button type="button" className="quiet-button" onClick={() => openDraftSave(row.fileName)}>Review draft</button>}
			{(row.state === 'saved' || row.state === 'error') && <button type="button" className="quiet-button" onClick={() => setAutoSaveOutcome(undefined)}>Dismiss</button>}
		</li>)}
	</ul>}
	</>;
	const explainDesign = () => hostBridge.post({ type: 'runHostAction', action: 'explainDesign' });
	return (
		<StudioTheme.Provider value={theme}><InputContext.Provider value={studioInputs}>
		<WorkingLine saving={savingTerraform && !workspaceOpen}/><ExplainDesign.Provider value={hostBridge.isHosted && hostSnapshot ? explainDesign : undefined}><AskAi.Provider value={askAi}><OpenComments.Provider value={hostBridge.isHosted && hostSnapshot ? openComments : undefined}><OpenDoc.Provider value={openPage}><LinkedPages.Provider value={pageStates}><PickProjectPage.Provider value={pickProjectPage}><KanbanContext.Provider value={kanbanHost}><TableContext.Provider value={tables ?? noTables}><MakeReal.Provider value={makeReal}><div className={'studio ' + mode + (canvasShown ? ' is-floating' : '') + (presenting ? ' is-presenting' : '') + ' theme-' + theme + (!libraryOpen || centreShown ? ' library-closed' : '') + (!inspectorOpen || centreShown ? ' inspector-closed' : '') + (resourceEditing ? ' resource-editing' : '') + (resourceEditing && detailTab === 'code' ? ' details-code' : '')}
			style={{ '--library-width': libraryWidth + 'px', '--inspector-width': (resourceEditing ? detailsWidth : inspectorWidth) + 'px', '--details-width':detailsWidth+'px' } as CSSProperties}>
			{(filePulse || saving || autoCodeSave.phase !== 'idle') && <div className={'studio-file-pulse' + (saving || autoCodeSave.phase !== 'idle' ? ' is-saving' : ' is-settled')} aria-hidden="true" />}
			 {guided && hostSnapshot && guided.workspaceId === hostSnapshot.workspaceId && guided.architectureId === hostSnapshot.architectureId && guided.sourceRevision === hostSnapshot.sourceRevision && <GuidedPreview preview={guided} current={architecture} theme={theme} dirty={canvasDirty || liveProjection.dirtyFiles.length > 0} close={() => setGuided(null)}/>}
			{identityReviewAction && <IdentityReviewDialog architecture={architecture} destroy={identityReviewAction==='destroyDeployment'} close={accepted=>{
				setIdentityReviewAction(undefined);
				if (accepted) hostBridge.post({type:'runHostAction',action:identityReviewAction,...(selectedVarFile?{varFile:selectedVarFile}:{})});
			}}/>}
			<VisualTopbar architecture={architecture} exported={exported} mode={mode} onMode={switchMode} name={architecture.name} revisions={history.past.length}
     libraryOpen={libraryOpen} inspectorOpen={inspectorOpen} errors={errorCount} warnings={warningCount - inputsNeeded} inputsNeeded={inputsNeeded} onInputs={() => { setInspectorOpen(true); setInspectorCategory('variables'); setDetailTab('form'); }} onIssues={showIssues} onDeployPanel={showDeploy}
     onUndo={() => dispatchLiveCanvasEdit({ type: 'undo' })} onRedo={() => dispatchLiveCanvasEdit({ type: 'redo' })} canRedo={!!history.future.length}
     theme={theme} onTheme={() => setThemeChoice(chooseTheme(theme === 'light' ? 'dark' : 'light', followedTheme))}
				onRename={renameArchitecture}
				onTechnical={() => switchMode('technical')} onExport={exportSample} onExportBundle={exportProjectBundle} onImportBundle={importProjectBundle} onOpenDocument={file => { void file.text().then(receiveDocument); }} onDatabaseText={() => { setDocumentOpen(false); setSchemaOpen({}); }} onImportDrawing={file => { void file.text().then(text => isDrawio(text) ? addDrawio(text) : /\.(?:sql|dbml|mmd)$/i.test(file.name) ? addDrawingText(text) : 'That is not a draw.io file.').then(wrong => { if (wrong) { setMessage(wrong); } }); }}
				canPresent={canvasShown} onPresent={() => { setDocumentOpen(false); setPresenting(true); }} documentOpen={documentOpen} onDocument={() => { if (mode !== 'visual') { switchMode('visual'); } setDocumentOpen(value => !value); }} onToggleLibrary={() => { setPatternsOpen(false); setLibraryOpen(value => !value); }} onToggleInspector={() => setInspectorOpen(value => !value)}
				host={hostBridge.isHosted ? {
					isHosted: true,
					sourceRevision: hostSnapshot?.sourceRevision,
					status: hostSnapshot?.status,
					notice: hostNotice,
					liveProjection,
					isDirty: unsavedChanges,
					missingProjectFiles: projectFileAdditions.length,
					onOrganiseFiles: organiseFileBlocks.length > 1 ? openOrganise : undefined,
					onImportCloud: canAddTerraform ? () => openCloudImport() : undefined,
					validating,
					saving,
					focusMode,
					onRefresh: () => hostBridge.post({ type: 'refresh' }),
					onValidate: runHostValidation,
					onSaveDraft: openSave,
					assistantOpen,
					onAssistant: () => setAssistantOpen(current => !current),
					onToggleFocusMode: () => hostBridge.post({ type: 'toggleFocusMode' }),
					onExportArtifact: exportHostArtifact,
					onExportPortableBundle: runHostExportPortableBundle,
					onInsertTemplate: () => hostBridge.post({ type: 'runHostAction', action: 'openTemplateLibrary' }),
					onSaveAsTemplate: () => hostBridge.post({ type: 'runHostAction', action: 'saveAsTemplate' }),
				} : undefined} />
			<div className="studio-body">
				<ResourceCatalogue key={hostSnapshot?.architectureId} architecture={architecture} liveSchemas={liveSchemas} choice={libraryProvider} setChoice={setLibraryProvider} selectedProvider={selected?.provider} onPattern={insertIdentityPattern} onBrowseIdentities={hostSnapshot ? () => hostBridge.post({type:'runHostAction',action:'browseIdentities'}) : undefined} onIdentityDiscovery={hostSnapshot ? () => hostBridge.post({ type:'runHostAction', action:'discoverIdentities' }) : undefined} onChooseSubscription={hostSnapshot ? () => hostBridge.post({ type: 'runHostAction', action: 'chooseAzureSubscription' }) : undefined} onDiscover={hostSnapshot ? provider => hostBridge.post({ type: 'requestLiveRegions', provider: provider === 'gcp' ? 'google' : provider }) : undefined} cloudRegions={cloudRegions} onDefaultRegion={(provider, region) => dispatch({ type: 'setDefaultRegion', provider, region })} onPaletteVersion={hostSnapshot ? (provider, version) => hostBridge.post({ type: 'selectPaletteVersion', provider, version }) : undefined} onUpgradeProvider={hostSnapshot ? runHostUpgradeProvider : undefined} onOpenProviderLibrary={hostBridge.isHosted ? () => hostBridge.post({ type: 'runHostAction', action: 'openProviderLibrary' }) : undefined} onAdd={addResource} onAddCatalogue={addCatalogueResource} onAddPolicy={addPolicy} onTemplate={addTemplate} onImportCloud={canAddTerraform ? () => openCloudImport() : undefined} onOpenTemplates={hostBridge.isHosted ? () => hostBridge.post({ type: 'runHostAction', action: 'openTemplateLibrary' }) : undefined} search={search} onSearch={setSearch} onImportModule={setModuleProvider}
					onComponentsOpen={openComponents} onReady={id => addReady(id)} onPatterns={openPatterns} onDiagrams={openDiagrams} componentPanel={patternsOpen && diagramsPicked ? <DiagramLibrary onAdd={id => addReady(id)} onClose={() => setPatternsOpen(false)}/> : patternsOpen ? <PatternLibrary onAdd={id => addReady(id)} onClose={() => { setPatternsOpen(false); setLibraryOpen(false); }} onDeployable={hostBridge.isHosted ? () => hostBridge.post({ type: 'runHostAction', action: 'openTemplateLibrary' }) : undefined}/> : componentsOpen && <ComponentLibrary components={components} project={hostBridge.isHosted ? componentHome.project : 'this project'} loose={componentHome.loose} onMoveIn={() => hostBridge.post({ type: 'componentsMoveIn' })} currentArchitecture={architecture.name} naming={namingComponent} onNamed={() => setNamingComponent(undefined)}
						onBack={() => setComponentsOpen(false)} onClose={() => { setComponentsOpen(false); setLibraryOpen(false); }} onAdd={item => insertComponent(item.id)}
						onRename={(componentId, name) => hostBridge.isHosted ? hostBridge.post({ type: 'componentRename', componentId, name }) : changeLocalComponents(list => list.map(item => item.id === componentId ? { ...item, name } : item))}
						onDelete={componentId => hostBridge.isHosted ? hostBridge.post({ type: 'componentDelete', componentId }) : changeLocalComponents(list => list.filter(item => item.id !== componentId))}
						onSaveSelection={selectedIds.length ? () => saveComponent(selectedIds) : undefined}/>}
					onLanes={addLanes} onDrawing={text => addDrawingText(text)} shapesOpen={shapesOpen} onShapesOpen={openShapes} onShapesBack={() => setShapesOpen(false)} onShapesClose={() => { setShapesOpen(false); if (shapesOnly.current) { setLibraryOpen(false); } }}
					tab={libraryTab} onTabChange={setLibraryTab}
     visible={libraryOpen && !centreShown} onClose={() => setLibraryOpen(false)}
					onDesignAdd={(kind,caption,shape,icon) => {
						const position = flow?.screenToFlowPosition({ x: innerWidth / 2, y: innerHeight / 2 });
						if (position) { addItem(kind, position, caption, shape, icon); }
					}} resizeHandle={<PaneResizeHandle side="library" width={libraryWidth} minimum={346} onCommit={setLibraryWidth} />} />
				<div className="design-area">
					<div className="canvas-shell">
						{!libraryOpen && !centreShown && !presenting && !documentOpen && <div className="canvas-tools library-opener"><button type="button" aria-label="Open the left panel" title="Open the left panel" aria-controls="resource-library" aria-expanded={false} onClick={() => { setPatternsOpen(false); setLibraryOpen(true); }}><PanelLeft size={18} aria-hidden="true"/></button></div>}
						{hostBridge.isHosted && showOrganiseAdvice && organiseAdvice && !changesShown && !agentPlayers.length && !buildDraft && (
							<aside className="organise-advice" role="status" aria-label="Organise Terraform files">
								<p><strong>{organiseAdvice.fileName} has {organiseAdvice.count} blocks.</strong> Terraform style guides suggest splitting a file this size by purpose, such as network.tf and compute.tf. You choose what moves; comments are kept and nothing changes in your infrastructure.</p>
								<div><button type="button" className="primary-button" onClick={() => openOrganise()}>Organise files…</button><button type="button" className="quiet-button" onClick={dismissOrganiseAdvice}>Not now</button></div>
							</aside>
						)}
						<Suspense fallback={<LoadingView label="Opening the view…"/>}>{centreShown && deployment ? <DeploymentCentre deployment={deployment} architecture={architecture} theme={theme} onClose={() => setDeploymentOpen(false)}
							onPlanAgain={deployment.destroy ? runHostDestroy : runHostDeploy} onShowChanges={deployment.planned?.length && deployment.stage !== 'succeeded' ? showChanges : undefined}
							onShowInDesign={id => { setDeploymentOpen(false); openResource(id); void flow?.fitView({ nodes: [{ id }], padding: 0.5, maxZoom: 1.2 }); }} /> :
						mode === 'technical' ? <TechnicalGraph architecture={architecture} fileValues={sourceValues} theme={theme} presentation={graphPresentation} onPresentation={presentGraph}
							selectedId={selectedId} onSelect={setSelectedId} onOpenDetails={openDetails} onEdit={graphEdit}
							sourceRevision={hostSnapshot?.sourceRevision} draftModified={canvasDirty} ephemeralSnapshotKey={liveProjection.ephemeralSnapshotKey} liveBufferState={liveBufferState}
							onInit={instance => setFlow(instance as never)} viewports={viewport}
							onExportImage={(svg, format) => { if (hostBridge.isHosted) { exportHostArtifact(format, svg, '-graph'); } else { void downloadSvg(svg, format, sanitizeDraftTfFileName(architecture.name).replace(/\.tf$/, '') + '-graph').catch(() => setMessage('Graph export failed')); } }}
							diagnostics={findings} hasSource={hasSourceById} onOpenSource={hostBridge.isHosted ? id => hostBridge.post({ type: 'openSource', nodeId: id }) : undefined}
							moduleInspections={hostBridge.isHosted && hostSnapshot ? moduleInspections : undefined}
							onInspectModule={hostBridge.isHosted && hostSnapshot ? inspectModulePath : undefined}
							plan={enginePlanReport ? { sourceRevision: enginePlanReport.sourceRevision, stale: enginePlanReport.sourceRevision !== hostSnapshot?.sourceRevision || canvasDirty, changes: enginePlanReport.resourceChanges } : undefined}
							changes={graphChanges} /> :
						<DesignCanvas onModule={setModuleProvider} buildDraft={buildDraft && hostSnapshot && buildDraft.workspaceId === hostSnapshot.workspaceId && buildDraft.architectureId === hostSnapshot.architectureId ? buildDraft : undefined}
							addedPulse={addedPulse} onAddProblem={setErrorNotice}
							agentMarks={agentMarks} agentPlayers={agentPlayers} cloudDrift={cloudDrift} onOpenCloudChanges={showDeploy} onOpenPatterns={openPatterns} onAddReady={addReady} presenting={presenting} onStopPresenting={() => setPresenting(false)} canUndo={!!history.past.length} canRedo={!!history.future.length} canvasComments={canvasComments} onCanvasComment={hostBridge.isHosted ? openCanvasComment : undefined} costBadges={costBadges} costRevision={hostSnapshot?.sourceRevision} architecture={shownDesign} design={architecture} activeView={activeView} onOpenView={openView} mode={mode} theme={theme} onThemeChange={chosen => setThemeChoice(chooseTheme(chosen, followedTheme))} selectedId={selectedId} selectedIds={selectedIds} onSelectionChange={setSelectedIds} dispatch={dispatchLiveCanvasEdit}
							onSelect={id => { setSelectedId(id); if (id && inspectorCategory === 'resources' && !architecture.resources.some(resource => resource.id === id)) { setDetailTab('form'); } }} onOpen={openResource} onOpenDetails={openDetails} onInit={setFlow} viewports={viewport} onViewMoved={canvasViewMoved}
							onDiagrams={openDiagrams} onPlaceDrawing={(text, at) => { if (canSketchTerraform && looksLikeTerraform(text)) { void addSketchTerraform(text); return true; } if (canAddTerraform && looksLikeTerraform(text)) { void addTerraform(text); return true; } if (isPackedDocument(text)) { setReceived(text); return true; } if (!schemaKind(text) && !isDrawio(text) && !isMermaid(text) && !/^\s*(?:<\?xml|<!DOCTYPE|<!--|<svg\b)/i.test(text)) { return false; } void Promise.resolve(addDrawingText(text, at)).then(wrong => { if (wrong) { setErrorNotice(wrong); } }); return true; }} onSaveComponent={saveComponent} onMakePage={makePage} onOpenComponents={openComponents} onPlaceComponent={insertComponent} onOpenShapes={openShapes} penSettings={pen} onPenSettings={changePen} onAddItem={addItem} onAddResource={addResource}
							onSaveSelectionAsTemplate={hostBridge.isHosted && hostSnapshot ? saveSelectionAsTemplate : undefined}
       onAddCatalogue={(type, provider, position, parentId) => {
        void loadCatalogue(provider).then(snapshot => { const entry = snapshot.entries.find(entry => entry.type === type) ?? paletteEntries(provider, snapshot.entries).find(entry => entry.type === type); if (entry) { addCatalogueResource(entry,provider,position,parentId); } else { setErrorNotice(type + ' is not in the provider catalogue.'); } }).catch(() => setErrorNotice('Unable to load the provider catalogue.'));
       }} />}</Suspense>
						{hostBridge.isHosted && assistantScope
							? assistantOpen ? !presenting && <StudioAssistant key={assistantScope} tags={chatTags} offered={chatOffered} onTag={(ids, on) => on ? tagInChat(ids, false) : setChatIds(now => now.filter(id => !ids.includes(id)))} onShowTag={showInChat} elements={() => askable(architecture, [...architecture.resources, ...architecture.items].map(item => item.id)).map(id => ({ id, tag: canvasTag(architecture, id) }))} ask={chatAsk} onAsked={() => setChatAsk(undefined)} start={assistantStart} scope={assistantScope} selected={selectedId} state={assistant?.scope === assistantScope ? assistant : undefined} post={hostBridge.post} close={closeAssistant}
								onQuickAdd={quickAdd} offers={canvasShown && !documentOpen ? (text, done) => <DrawOffers {...withoutAi} text={text} onDone={done}/> : undefined}/>
								: canvasShown && !presenting && !documentOpen && <ChatBar onOpen={text => { setAssistantStart(text); setAssistantOpen(true); }} onQuickAdd={quickAdd} onImportCloud={canAddTerraform && !architecture.resources.length ? () => openCloudImport() : undefined}/>
							: canvasShown && !presenting && !documentOpen && <CommandBar {...withoutAi} onQuickAdd={quickAdd}/>}
						{canvasShown && !presenting && !documentOpen && !!waitingAsks.length && <ChangeAsk changes={waitingAsks} onAnswer={(action, value) => hostBridge.post({ type: 'studioRequest', scope: assistantScope, action, value, version: 0 })}/>}
						{canvasShown && !presenting && !documentOpen && !buildDraft && !waitingAsks.length && <AgentNews architecture={architecture} edits={agentEdits} onShow={showAgentChange} onHistory={hostBridge.isHosted ? () => hostBridge.post({ type: 'openRestoreCenter' }) : undefined} onClose={() => setAgentEdits(edits => edits.filter(edit => edit.state === 'working'))}/>}
						{documentOpen && canvasShown && <DocumentView onLink={openPageLink} architecture={shownDesign} dispatch={dispatch} onClose={() => setDocumentOpen(false)} onEdit={setDocId} onShow={id => { setDocumentOpen(false); showOnCanvas(id); }} onNewPage={newPage} onSend={() => setSending({})} onDownload={text => saveTextFile('markdown', sanitizeDraftTfFileName(architecture.name).replace(/\.tf$/, '.md'), text)}/>}
						{documented && canvasShown && !presenting && <DocPanel key={documented.id} onSplit={(title, body) => splitPageCard(documented.id, title, body)} onDraw={drawText} element={documented} elements={linkable} backlinks={mentions} onOpenElement={openElement} onSend={() => setSending({ only: documented.id })} help={pageHelp(documented.id, linkable.find(item => item.id === documented.id)?.title ?? 'Untitled')} {...(hostBridge.isHosted ? { onKeep: keepPage, onOpenFile: (file: string) => hostBridge.post({ type: 'canvasPageOpen', path: file }) } : {})} dispatch={dispatch} onClose={() => { setDocId(''); document.querySelector<HTMLElement>('main.canvas')?.focus(); }} onLocate={() => { setDocumentOpen(false); showOnCanvas(documented.id); }}/>}
						{schemaOpen && !documented && canvasShown && !presenting && !documentOpen && <SchemaPanel architecture={architecture} only={schemaOpen.only} onAll={() => setSchemaOpen({})} dispatch={dispatch} middle={viewMiddle} onSave={saveSchema} onClose={() => { setSchemaOpen(undefined); document.querySelector<HTMLElement>('main.canvas')?.focus(); }}/>}
						<Suspense fallback={null}>{sending && <SendDocument architecture={shownDesign} only={sending.only} picture={presentationSvg} onFile={(name, text) => saveTextFile('html', name, text)} onClose={() => setSending(undefined)}/>}
							{received && <OpenDocument text={received} onAdd={addPackedPages} onClose={() => setReceived('')}/>}</Suspense>
						{discussed && !documented && canvasShown && !presenting && !documentOpen && <CommentPanel key={discussed.id} architecture={architecture} elementId={discussed.id} comments={canvasComments?.items ?? []} model={canvasComments?.model} asking={asking} answered={answered} elements={linkable} setup={editSetup} schemas={liveSchemas} onAsk={askModel}
							onAct={(action, id) => hostBridge.post({ type: 'canvasComment', action, id })} onChooseModel={() => hostBridge.post({ type: 'canvasModel' })} onApply={applyModelEdits} onClose={() => { setCommentId(''); document.querySelector<HTMLElement>('main.canvas')?.focus(); }} onLocate={() => showOnCanvas(discussed.id)}/>}
						{startContext && drawing && sketch && <SketchBar name={sketch.name} draft={sketch.draft} file={sketch.file} savedAt={sketch.savedAt} saving={sketchSaving} error={sketchError} projectName={startContext.projectOpen ? startContext.projectName ?? 'this project' : undefined} onRename={renameSketch} onKeep={() => keepSketch()} onSaveAs={() => keepSketch(true)} onMakeProject={() => { setSetupError(''); setSetupOpen(true); }} onSaveToProject={openSave} onBack={closeSketch} />}
						{startContext && !drawing && <StartScreen context={startContext}
							sketches={{
								recent: sketchLists.recent,
								deleted: sketchLists.deleted,
								open: sketchId => hostBridge.post({ type: 'sketchOpen', sketchId }),
								remove: sketchId => hostBridge.post({ type: 'sketchDelete', sketchId }),
								restore: sketchId => hostBridge.post({ type: 'sketchRestore', sketchId }),
							}}
							onAction={(action, architectureId) => hostBridge.post({ type: 'startAction', action, ...(architectureId ? { architectureId } : {}) })}
							onQuickSketch={hostBridge.isHosted ? startQuickSketch : () => setDrawing(true)}
							onNewProject={() => { setSetupError(''); setSetupOpen(true); }} />}
					</div>
				</div>
				<aside id="resource-inspector" className="inspector" aria-label="Resource inspector" hidden={!inspectorOpen || centreShown}>
					<PaneResizeHandle side="inspector" width={resourceEditing ? detailsWidth : inspectorWidth} minimum={INSPECTOR_MIN_WIDTH} onCommit={resourceEditing ? setDetailsWidth : setInspectorWidth} />
     <div className="inspector-switchbar" role="group" aria-label="Resource view">
      <button aria-label="Block view" title="Block view" aria-pressed={detailTab === 'form'} onClick={() => { setDetailTab('form'); if (!selected && inspectorCategory === 'resources') { setOverview(true); } }}><ListTree size={16}/></button>
      <button aria-label="Code view" title="Code view" aria-pressed={detailTab === 'code'} onClick={() => { setDetailTab('code'); if (inspectorCategory === 'resources') { setOverview(false); } }}><Code2 size={16}/></button>
      <button className="inspector-issues-tab" aria-label={`Checks and issues: ${errorCount} ${errorCount === 1 ? 'error' : 'errors'}, ${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`} title={`${errorCount} errors · ${warningCount} warnings`} aria-pressed={detailTab === 'issues'} onClick={() => showIssues('all')}>
       <AlertCircle size={14}/><span>Issues</span>
       {errorCount > 0 && <span className="tab-count-badge is-error" aria-hidden="true">{errorCount}</span>}
       {warningCount > 0 && <span className="tab-count-badge is-warning" aria-hidden="true">{warningCount}</span>}
      </button>
      {hostBridge.isHosted && <button className="inspector-issues-tab inspector-history-tab" aria-label="History" title="The edits of this session: go back, take a snapshot, see what changed" aria-pressed={detailTab === 'history'} onClick={() => { setInspectorOpen(true); setDetailTab('history'); }}><History size={14}/><span>History</span></button>}
      <button className="inspector-issues-tab inspector-deploy-tab" aria-label="Deploy" title="Deploy: preview plan, deploy or destroy" aria-pressed={detailTab === 'deploy'} onClick={showDeploy}><Rocket size={14}/><span>Deploy</span></button>
      <span className="spacer"/><button aria-label="Close resource inspector" onClick={() => setInspectorOpen(false)}><PanelRightClose size={15}/></button>
     </div>
     <div className="inspector-categories" role="group" aria-label="Architecture elements" hidden={detailTab === 'history'}>
      <button aria-label="Resources" title="Resources" aria-pressed={inspectorCategory === 'resources'} onClick={() => { setInspectorCategory('resources'); setDetailTab('form'); setOverview(true); }}><Boxes size={15}/>Resources</button>
      <button ref={variablesButton} aria-label="Variables" title="Variables" aria-pressed={inspectorCategory === 'variables'} onClick={() => { setInspectorCategory('variables'); setDetailTab('form'); }}><Variable size={15}/>Variables</button>
      <button aria-label="Outputs" title="Outputs" aria-pressed={inspectorCategory === 'outputs'} onClick={() => { setInspectorCategory('outputs'); setDetailTab('form'); }}><LogOut size={15}/>Outputs</button>
     </div>
     {inspectorCategory === 'resources' && detailTab !== 'issues' && detailTab !== 'deploy' && detailTab !== 'history' && !overview && selected && <>
						<div className="inspector-title">
							<button className="inspector-back" aria-label="Back to architecture overview" onClick={() => { setOverview(true); setDetailTab('form'); }}><ArrowLeft /></button>
							<img src={'./assets/' + resourceDefinition(selected).icon} alt="" /><div><h2>{resourceTitle(selected, architecture)}</h2><span>{resourceDefinition(selected).label}</span></div>
							<div className="form-action-row">{hostBridge.isHosted && hasSourceById[selected.id] && <button aria-label="Open Terraform source" title="Open Terraform source in editor" onClick={() => hostBridge.post({ type: 'openSource', nodeId: selected.id })}><FileCode2 /></button>}<button aria-label="Open focused resource workspace" title="Open focused resource workspace" onClick={() => openDetails(selected.id)}><PanelsTopLeft /></button><button aria-label="Focus selected resource" title="Focus selected resource" onClick={() => { void flow?.fitView({ nodes: [{ id: selected.id }], padding: 0.5, maxZoom: 1.5 }); }}><Scan /></button></div>
						</div>
						{selectedEstimate && <p className="inspector-estimate" title="Estimated from catalogue prices. This is not a bill.">{selectedEstimate}<small>Catalogue estimate. This is not a bill.</small></p>}
     </>}
     <div className={'inspector-content'+(detailTab==='code'&&inspectorCategory==='resources'?' inspector-content-code':'')+(detailTab==='history'?' inspector-content-history':'')}>
     {detailTab === 'history' ? <SessionHistory history={history} savedStep={savedStep} pins={sessionPins} onJump={index => dispatch({ type: 'jumpTo', index })} onDrop={index => dispatch({ type: 'dropSteps', index })} onClear={() => dispatch({ type: 'clearSteps' })} onPin={index => setSessionPins(pins => pinStep(pins, history, index))} onOpenPin={pin => dispatch({ type: 'applyContent', architecture: pin.architecture, label: `Went back to ${pin.label}` })} onRenamePin={(id, label) => setSessionPins(pins => pins.map(pin => pin.id === id ? { ...pin, label } : pin))} onUnpin={id => setSessionPins(pins => pins.filter(pin => pin.id !== id))} onShow={showOnCanvas} onOpenRestoreCenter={() => hostBridge.post({ type: 'openRestoreCenter' })}/> : detailTab === 'issues' ? <IssuesPanel architecture={architecture} findings={findings} onReveal={revealIssue} onFix={(finding, fix) => { const resource = architecture.resources.find(item => item.id === finding.resourceId); if (resource && finding.path && fix) { dispatch({ type: 'settleContainer', id: resource.id, path: finding.path, use: fix.use }); } else if (resource && finding.path) { dispatch({ type: 'applyResourceCode', resources: [useNameReference(resource, finding.path)] }); } }} guidance={architectureGuidance} onGuidanceAction={handleGuidanceAction} severityFilter={issueFilter} onSeverityFilterChange={setIssueFilter} host={hostBridge.isHosted ? { isHosted: true, hasWorkspace: !!hostSnapshot, sourceRevision: hostSnapshot?.sourceRevision, validationRun, engineReport, enginePlanReport, dependencyReport, exportAuditReport, offlineMirrorReadiness, engineInitReport, availableEngine, installedEngines, validating, planning, initializingOffline, onRunValidation: runHostValidation, onRunEngineValidate: runHostEngineValidate, onOpenLocation: openIssueLocation, onRunEnginePlan: runHostEnginePlan, onRunEngineInitOffline: runHostEngineInitOffline, onFormatArchitecture: runHostFormatArchitecture, onExportPortableBundle: runHostExportPortableBundle, onUpgradeProvider: runHostUpgradeProvider, onDeploy: runHostDeploy, onDestroy: runHostDestroy, localErrors: findings.filter(finding => finding.severity === 'error').length, localWarnings: findings.filter(finding => finding.severity === 'warning').length } : undefined}/> : detailTab === 'deploy' ? <DeployPanel onShowIssues={() => showIssues()} cloudChanges={hostSnapshot ? <CloudChanges architecture={architecture} drift={cloudDrift} schemas={liveSchemas} dispatch={dispatch} onCheck={checkCloud} onReveal={id => { setSelectedId(id); void flow?.fitView({ nodes: [{ id }], padding: 0.5, maxZoom: 1.5 }); }} onEdit={openResource} onDeploy={runHostDeploy} onShowChanges={showChanges}/> : undefined} deployment={deployment ? { stage: deployment.stage, destroy: deployment.destroy } : undefined} onOpenDeploymentCentre={() => setDeploymentOpen(true)} onShowChanges={showChanges} host={hostBridge.isHosted ? { isHosted: true, hasWorkspace: !!hostSnapshot, sourceRevision: hostSnapshot?.sourceRevision, validationRun, engineReport, enginePlanReport, dependencyReport, exportAuditReport, offlineMirrorReadiness, engineInitReport, availableEngine, installedEngines, engineChoice, onSetEngineChoice: chooseEngine, validating, planning, initializingOffline, initializingProviders, isLinkedRepository, varFiles: deployVarFiles, autoVarFiles: deployAutoVarFiles, selectedVarFile, deployEnvironment, deployTargetSummary, deployStateSummary, onSelectVarFile: selectDeployVarFile, onOpenSourceFile: openDeploySourceFile, onOpenCloudAccounts: openDeployCloudAccounts, onRunValidation: runHostValidation, onRunEngineValidate: runHostEngineValidate, onOpenLocation: openIssueLocation, onRunEnginePlan: runHostEnginePlan, onRunEngineInit: runHostEngineInit, onRunEngineInitOffline: runHostEngineInitOffline, onFormatArchitecture: runHostFormatArchitecture, onExportPortableBundle: runHostExportPortableBundle, onUpgradeProvider: runHostUpgradeProvider, onDeploy: runHostDeploy, onDestroy: runHostDestroy, localErrors: findings.filter(finding => finding.severity === 'error').length, localWarnings: findings.filter(finding => finding.severity === 'warning').length } : undefined}/> : inspectorCategory === 'variables' || inspectorCategory === 'outputs' ? null : <>

					{detailTab === 'code' && !selected ? null : overview ? (
						<ArchitectureOverview architecture={architecture} onSelect={id => { setSelectedId(id); setOverview(false); setDetailTab('form'); }} onUpdateSetting={(id, name, value) => { const resource = architecture.resources.find(item => item.id === id); if (resource) { dispatch({ type: 'update', id, patch: { settings: { ...resource.settings, [name]: value } } }); } }} />
      ) : selected ? (
						<FieldIssuesContext.Provider value={selectedFieldIssues}>
       {detailTab === 'form' && <div>
							<ResourceFields onAddChildResource={(type, parentId, options) => { const parent = architecture.resources.find(item => item.id === parentId); if (!parent) { return; } void loadCatalogue(parent.provider).then(snapshot => { const entry = snapshot.entries.find(item => item.type === type); if (entry) { const binding = subnetRangeFieldBinding(type, options?.variableId); const chosen = binding ? undefined : (options?.cidr ?? nextFreeRange(architecture, parent)); const seed = { ...(subnetSeedSettings(type, chosen) ?? {}), ...(options?.availabilityZone && type === 'aws_subnet' ? { availability_zone: options.availabilityZone } : {}) }; addCatalogueResource(entry, parent.provider, undefined, parentId, Object.keys(seed).length ? seed : undefined, options?.name, undefined, binding); } else { setMessage('No ' + type + ' in the provider catalogue.'); } }).catch(() => setMessage('Unable to load the provider catalogue.')); }} onConvertInlineSubnets={(parentId, conversions) => { const parent = architecture.resources.find(item => item.id === parentId); if (!parent || !conversions.length) { return; } void loadCatalogue(parent.provider).then(snapshot => { const entry = snapshot.entries.find(item => item.type === 'azurerm_subnet'); if (!entry) { setMessage('No azurerm_subnet in the provider catalogue.'); return; } const convertedIds = new Set(conversions.map(item => item.blockId)); dispatch({ type: 'update', id: parentId, patch: { blocks: parent.blocks.filter(block => !convertedIds.has(block.id)) } }); for (const item of conversions) { const seed = item.addressPrefixes.length ? { address_prefixes: JSON.stringify(item.addressPrefixes) } : undefined; addCatalogueResource(entry, parent.provider, undefined, parentId, seed, item.name); } setMessage('Converted ' + conversions.length + ' inline subnet' + (conversions.length === 1 ? '' : 's') + ' to separate azurerm_subnet resources.'); }).catch(() => setMessage('Unable to load the provider catalogue.')); }} onConvertInlineNsgRules={(nsgId, conversions) => { const nsg = architecture.resources.find(item => item.id === nsgId); if (!nsg || !conversions.length) { return; } void loadCatalogue(nsg.provider).then(snapshot => { const entry = snapshot.entries.find(item => item.type === 'azurerm_network_security_rule'); if (!entry) { setMessage('No azurerm_network_security_rule in the provider catalogue.'); return; } const convertedIds = new Set(conversions.map(item => item.blockId)); dispatch({ type: 'update', id: nsgId, patch: { blocks: nsg.blocks.filter(block => !convertedIds.has(block.id)) } }); for (const item of conversions) { addCatalogueResource(entry, nsg.provider, undefined, nsg.parentId, item.settings, item.name, { [bindingKey({ kind: 'setting', name: 'network_security_group_name' })]: { refs: [{ resourceId: nsgId, attribute: 'name' }] } }); } setMessage('Converted ' + conversions.length + ' inline security rule' + (conversions.length === 1 ? '' : 's') + ' to separate azurerm_network_security_rule resources.'); }).catch(() => setMessage('Unable to load the provider catalogue.')); }} onConvertInlineRoutes={(routeTableId, conversions) => { const rt = architecture.resources.find(item => item.id === routeTableId); if (!rt || !conversions.length) { return; } const targetType = conversions[0].targetType; void loadCatalogue(rt.provider).then(snapshot => { const entry = snapshot.entries.find(item => item.type === targetType); if (!entry) { setMessage('No ' + targetType + ' in the provider catalogue.'); return; } const convertedIds = new Set(conversions.map(item => item.blockId)); dispatch({ type: 'update', id: routeTableId, patch: { blocks: rt.blocks.filter(block => !convertedIds.has(block.id)) } }); const refField = targetType === 'azurerm_route' ? 'route_table_name' : 'route_table_id'; const refAttr = targetType === 'azurerm_route' ? 'name' : 'id'; for (const item of conversions) { addCatalogueResource(entry, rt.provider, undefined, rt.parentId, item.settings, item.name, { [bindingKey({ kind: 'setting', name: refField })]: { refs: [{ resourceId: routeTableId, attribute: refAttr }] } }); } setMessage('Converted ' + conversions.length + ' inline route' + (conversions.length === 1 ? '' : 's') + ' to separate ' + targetType + ' resources.'); }).catch(() => setMessage('Unable to load the provider catalogue.')); }} onConvertInlineAwsSgRules={(sgId, conversions) => { const sg = architecture.resources.find(item => item.id === sgId); if (!sg || !conversions.length) { return; } void loadCatalogue('aws').then(snapshot => { const convertedIds = new Set(conversions.map(item => item.blockId)); dispatch({ type: 'update', id: sgId, patch: { blocks: sg.blocks.filter(block => !convertedIds.has(block.id)) } }); for (const item of conversions) { const entry = snapshot.entries.find(e => e.type === item.targetType); if (entry) { addCatalogueResource(entry, 'aws', undefined, sg.parentId, item.settings, item.name, { [bindingKey({ kind: 'setting', name: 'security_group_id' })]: { refs: [{ resourceId: sgId, attribute: 'id' }] } }); } } setMessage('Converted ' + conversions.length + ' inline AWS security group rule' + (conversions.length === 1 ? '' : 's') + ' to separate rule resources.'); }).catch(() => setMessage('Unable to load the provider catalogue.')); }} resource={selected} dispatch={dispatchLiveCanvasEdit} architecture={architecture} liveSchemas={liveSchemas} cloudRegions={cloudRegions} azureVmOfferings={hostBridge.isHosted ? { byLocation: azureVmSizesByLocation, onLoad: requestAzureVmSizes, pricesByLocation: azureVmPricesByLocation, onLoadPrices: requestAzureVmPrices } : undefined} azureAksOfferings={hostBridge.isHosted ? { byLocation: azureAksVersionsByLocation, onLoad: requestAzureAksVersions } : undefined} azureDiskOfferings={hostBridge.isHosted ? { byLocation: azureDiskSkusByLocation, onLoad: requestAzureDiskSkus } : undefined} azureVmImageOfferings={hostBridge.isHosted ? { byLocation: azureVmImagesByLocation, onLoad: requestAzureVmImages } : undefined} awsInstanceTypeOfferings={hostBridge.isHosted ? { byRegion: awsInstanceTypesByRegion, onLoad: requestAwsInstanceTypes } : undefined} awsEksOfferings={hostBridge.isHosted ? { byRegion: awsEksVersionsByRegion, onLoad: requestAwsEksVersions } : undefined} gcpMachineTypeOfferings={hostBridge.isHosted ? { byLocation: gcpMachineTypesByLocation, onLoad: requestGcpMachineTypes } : undefined} gcpGkeOfferings={hostBridge.isHosted ? { byLocation: gcpGkeVersionsByLocation, onLoad: requestGcpGkeVersions } : undefined} azurePostgresOfferings={hostBridge.isHosted ? { byLocation: azurePostgresSkusByLocation, onLoad: requestAzurePostgresSkus } : undefined} awsRdsOfferings={hostBridge.isHosted ? { byKey: awsRdsOfferingsByKey, onLoad: requestAwsRdsOfferings } : undefined} gcpSqlOfferings={hostBridge.isHosted ? { byLocation: gcpSqlTiersByLocation, onLoad: requestGcpSqlTiers } : undefined} azureStorageOfferings={hostBridge.isHosted ? { byLocation: azureStorageSkusByLocation, onLoad: requestAzureStorageSkus } : undefined} awsAzOfferings={hostBridge.isHosted ? { byRegion: awsAzsByRegion, onLoad: requestAwsAvailabilityZones } : undefined} gcpZoneOfferings={hostBridge.isHosted ? { byLocation: gcpZonesByLocation, onLoad: requestGcpZones } : undefined} liveInventoryOfferings={hostBridge.isHosted ? { azureResourceGroups: azureResourceGroupsState, onLoadAzureResourceGroups: requestAzureResourceGroups, awsVpcsByRegion, onLoadAwsVpcs: requestAwsVpcs, gcpNetworks: gcpNetworksState, onLoadGcpNetworks: requestGcpNetworks } : undefined} existingCloud={hostBridge.isHosted ? { byType: azureExistingByType, onLoad: requestAzureExistingResources, onUse: chooseExistingCloudResource } : undefined} moduleInspection={hostBridge.isHosted && hostSnapshot && selected.kind === 'module' ? { loading: !!moduleInspections[selected.name]?.loading, inspection: moduleInspections[selected.name]?.inspection ?? null, error: moduleInspections[selected.name]?.error, onInspect: () => inspectModuleResource(selected.name) } : undefined} hasSource={hostBridge.isHosted && !!hasSourceById[selected.id]} onOpenSource={hostBridge.isHosted ? () => hostBridge.post({ type: 'openSource', nodeId: selected.id }) : undefined} onRevealResource={openResource} onConfigureTerraform={query=>{setDetailTab('code');setInspectorOpen(true);if(query){setCodeReveal({id:Date.now(),query});}}} onCreateAssociation={createAssociation} onVisualizePolicy={visualizePolicy} providerConfigs={scaffoldInventory?.providerConfigs} onManageVariables={()=>{setInspectorCategory('variables');setDetailTab('form');requestAnimationFrame(()=>variablesButton.current?.focus());}} />
							<div className="inspector-section"><h3>Connections</h3>
								<p>{architecture.connections.filter(connection => endpointElementId(connection.target) === selected.id).length} incoming · {architecture.connections.filter(connection => endpointElementId(connection.source) === selected.id).length} outgoing</p>
							</div>
							<button className="delete-button" disabled={selected.canvasLocked} onClick={() => { dispatch({ type: 'delete', id: selected.id }); setSelectedId(''); setMessage('Resource removed. Undo restores its connections.'); }}>Delete Resource</button>
       </div>}
						</FieldIssuesContext.Provider>
					) : selectedItem ? (
						<div className="board-item-inspector">
							<h2>{drawingKindLabel(selectedItem)}</h2>
							{selectedItem.canvasLocked ? <p className="muted">This element is locked. Unlock it from the canvas bar or with Ctrl+L to edit it.</p> : <ElementAppearance item={selectedItem} ids={[selectedItem.id]} dispatch={dispatch}/>}
							{!selectedItem.table && <p className="muted">Double-click on the canvas to type. Drag to move; select to resize, and use the + handles to add a connected copy.</p>}
							<button className="delete-button" disabled={selectedItem.canvasLocked} onClick={() => { dispatch({ type: 'deleteItem', id: selectedItem.id }); setSelectedId(''); }}><Trash2 size={13} aria-hidden="true"/>Delete {drawingKindLabel(selectedItem).toLowerCase()}</button>
						</div>
					) : <div className="empty-inspector"><h2>Select an element</h2><p>Choose a resource, note, text, shape or frame on the canvas.</p></div>}
     </>}
     <div className="variable-container" hidden={inspectorCategory !== 'variables' || detailTab === 'issues' || detailTab === 'deploy' || detailTab === 'history'}><VariablePanel planFile={selectedVarFile} onPlanFile={selectDeployVarFile} onNavigate={openResource} architecture={architecture} dispatch={dispatchLiveCanvasEdit} code={detailTab === 'code'} azureRegions={cloudRegions.azure} selectedIds={selectedIds} provenance={variableProvenance} fileVariables={sourceMeta.variables} onOpenTerraform={hostSnapshot ? fileName => hostBridge.post({ type: 'openSourceLocation', fileName, sourceRevision: hostSnapshot.sourceRevision }) : undefined}/></div>
     {inspectorCategory === 'outputs' && detailTab !== 'issues' && detailTab !== 'deploy' && detailTab !== 'history' && outputsProvenance && <OutputsPanel provenance={outputsProvenance} />}
     <CodePanel reveal={codeReveal} agentEdits={agentEdits} resource={selected} architecture={architecture} dispatch={dispatch} liveSchema={selected ? liveSchemas[schemaKey(resourceDefinition(selected).type, selected.blockKind)] : undefined} schemaPreview={selected ? schemaPreviews[selected.id] : undefined} onRequestSchemaPreview={hostBridge.isHosted ? (resourceId, draft) => hostBridge.post({ type: 'renderResourceDraft', resourceId, draft }) : undefined} hidden={!inspectorOpen || detailTab !== 'code' || inspectorCategory !== 'resources'} hasSource={hostBridge.isHosted && !!selected && !!hasSourceById[selected.id]} onOpenSource={hostBridge.isHosted && selected ? () => hostBridge.post({ type: 'openSource', nodeId: selected.id }) : undefined} onSaveFile={hostBridge.isHosted && hostSnapshot ? file => openDraftSave(file) : undefined} onAutoApply={hostBridge.isHosted && hostSnapshot ? autoApplyCode : undefined} />
     </div>
				</aside>
			</div>
			{liveBanner && (
				<div className={'live-projection-banner' + (liveBanner.tone === 'error' ? ' is-error' : '') + (pendingConflicts.length > 0 ? ' has-conflicts' : '')} role={liveBanner.tone === 'error' ? 'alert' : 'status'}>
					<span>{liveBanner.text}</span>
					<button type="button" className="quiet-button" onClick={() => hostBridge.post({ type: 'refresh' })}>Refresh</button>
				</div>
			)}
			{pendingConflicts.length > 0 && (
				<div className="source-conflict-banner" role="alert">
					<span>{pendingConflicts.length === 1 ? '1 source conflict to review' : `${pendingConflicts.length} source conflicts to review`}</span>
					<button type="button" className="primary-button" onClick={() => setConflictDialogOpen(true)}>Review conflicts</button>
				</div>
			)}
			{!workspaceOpen && saveFeedback}
			<div className="sr-only" aria-live="polite" aria-atomic="true">{srMessage}</div>
			{notice && <div key={notice.id} className={'studio-action-status' + (notice.tone === 'added' ? ' is-added' : notice.tone === 'error' ? ' is-error' : '') + (notice.canUndo && history.past.length ? ' has-action' : '')} role={notice.tone === 'error' ? 'alert' : 'status'} onMouseEnter={() => setNoticePinned(true)} onMouseLeave={() => setNoticePinned(false)} onFocus={() => setNoticePinned(true)} onBlur={() => setNoticePinned(false)}>
				{statusText.endsWith('…') ? <LoaderCircle size={13} className="spin" aria-hidden="true"/> : (notice.tone === 'added' || notice.tone === 'error') && <span className="studio-status-dot" aria-hidden="true"/>}
				<span>{statusText}</span>
				{notice.canUndo && history.past.length > 0 && <button type="button" className="studio-status-undo" onClick={() => { dispatchLiveCanvasEdit({ type: 'undo' }); setNotice(null); setNoticePinned(false); }}>Undo</button>}
			</div>}<footer className="sr-only"><span>{hostBridge.isHosted ? (hostSnapshot ? 'Connected · rev ' + hostSnapshot.sourceRevision.slice(0, 8) : 'Connecting') : (history.past.length ? 'Modified draft' : 'Original sample') + ' · In-memory preview'}</span></footer>
			{hostBridge.isHosted && <SourceConflictDialog open={conflictDialogOpen} conflicts={pendingConflicts} onKeepStudio={keepStudioConflict} onUseSource={useSourceConflict} onKeepAllStudio={keepAllStudioConflicts} onUseAllSource={useAllSourceConflicts} onClose={() => setConflictDialogOpen(false)} />}
			{workspaceResource && <ResourceWorkspace onOpenTerraform={hostSnapshot ? fileName => hostBridge.post({ type: 'openSourceLocation', fileName, sourceRevision: hostSnapshot.sourceRevision }) : undefined} saveFeedback={saveFeedback} formDispatch={dispatchLiveCanvasEdit} open={workspaceOpen} resource={workspaceResource} schemaPreview={schemaPreviews[workspaceResource.id]} onRequestSchemaPreview={hostBridge.isHosted ? (resourceId, draft) => hostBridge.post({ type: 'renderResourceDraft', resourceId, draft }) : undefined} architecture={architecture} dispatch={dispatch} liveSchemas={liveSchemas} cloudRegions={cloudRegions} azureVmOfferings={hostBridge.isHosted ? { byLocation: azureVmSizesByLocation, onLoad: requestAzureVmSizes, pricesByLocation: azureVmPricesByLocation, onLoadPrices: requestAzureVmPrices } : undefined} azureAksOfferings={hostBridge.isHosted ? { byLocation: azureAksVersionsByLocation, onLoad: requestAzureAksVersions } : undefined} azureDiskOfferings={hostBridge.isHosted ? { byLocation: azureDiskSkusByLocation, onLoad: requestAzureDiskSkus } : undefined} azureVmImageOfferings={hostBridge.isHosted ? { byLocation: azureVmImagesByLocation, onLoad: requestAzureVmImages } : undefined} awsInstanceTypeOfferings={hostBridge.isHosted ? { byRegion: awsInstanceTypesByRegion, onLoad: requestAwsInstanceTypes } : undefined} awsEksOfferings={hostBridge.isHosted ? { byRegion: awsEksVersionsByRegion, onLoad: requestAwsEksVersions } : undefined} gcpMachineTypeOfferings={hostBridge.isHosted ? { byLocation: gcpMachineTypesByLocation, onLoad: requestGcpMachineTypes } : undefined} gcpGkeOfferings={hostBridge.isHosted ? { byLocation: gcpGkeVersionsByLocation, onLoad: requestGcpGkeVersions } : undefined} azurePostgresOfferings={hostBridge.isHosted ? { byLocation: azurePostgresSkusByLocation, onLoad: requestAzurePostgresSkus } : undefined} awsRdsOfferings={hostBridge.isHosted ? { byKey: awsRdsOfferingsByKey, onLoad: requestAwsRdsOfferings } : undefined} gcpSqlOfferings={hostBridge.isHosted ? { byLocation: gcpSqlTiersByLocation, onLoad: requestGcpSqlTiers } : undefined} azureStorageOfferings={hostBridge.isHosted ? { byLocation: azureStorageSkusByLocation, onLoad: requestAzureStorageSkus } : undefined} awsAzOfferings={hostBridge.isHosted ? { byRegion: awsAzsByRegion, onLoad: requestAwsAvailabilityZones } : undefined} gcpZoneOfferings={hostBridge.isHosted ? { byLocation: gcpZonesByLocation, onLoad: requestGcpZones } : undefined} liveInventoryOfferings={hostBridge.isHosted ? { azureResourceGroups: azureResourceGroupsState, onLoadAzureResourceGroups: requestAzureResourceGroups, awsVpcsByRegion, onLoadAwsVpcs: requestAwsVpcs, gcpNetworks: gcpNetworksState, onLoadGcpNetworks: requestGcpNetworks } : undefined} existingCloud={hostBridge.isHosted ? { byType: azureExistingByType, onLoad: requestAzureExistingResources, onUse: chooseExistingCloudResource } : undefined} moduleInspection={hostBridge.isHosted && hostSnapshot && workspaceResource.kind === 'module' ? { loading: !!moduleInspections[workspaceResource.name]?.loading, inspection: moduleInspections[workspaceResource.name]?.inspection ?? null, error: moduleInspections[workspaceResource.name]?.error, onInspect: () => inspectModuleResource(workspaceResource.name) } : undefined} diagnostics={findings} guidance={resourceGuidance} onGuidanceAction={handleGuidanceAction} variableProvenance={variableProvenance} hasSource={hostBridge.isHosted && !!hasSourceById[workspaceResource.id]} onOpenSource={hostBridge.isHosted ? () => hostBridge.post({ type: 'openSource', nodeId: workspaceResource.id }) : undefined} onSaveFile={hostBridge.isHosted && hostSnapshot ? file => openDraftSave(file) : undefined} onAutoApply={hostBridge.isHosted && hostSnapshot ? autoApplyCode : undefined} onNavigate={id=>{setWorkspaceResourceId(id);setSelectedId(id);}} onClose={() => setWorkspaceOpen(false)} />}
			{cloudImport && hostSnapshot && <CloudImportDialog key={hostSnapshot.architectureId} open={cloudImport.open} start={cloudImport.start} turn={cloudImport.turn} architectureName={architecture.name} awsRegion={defaultRegionFor(architecture, 'aws')} awsRegions={hostCloudRegions.aws?.regions.map(region => region.name) ?? providerRegions.aws} lists={cloudLists} dirty={canvasDirty} onLoad={loadCloudList} onLink={openDeployCloudAccounts} onRead={readFromCloud} onAdd={addFromCloud} onDeploy={showDeploy} onReady={() => setCloudImport(current => current && { ...current, open: true })} onClose={() => setCloudImport(current => current && { ...current, open: false })} />}
			{hostBridge.isHosted && <OrganiseFilesDialog open={organiseOpen} blocks={organiseFileBlocks} initialFile={organiseImportFile ?? organiseAdvice?.fileName} dirty={organiseDirty} checking={saving} busy={organiseBusy} preview={organisePreview} error={organiseError} onPreview={previewOrganise} onDiscardPreview={() => { setOrganisePreview(null); setOrganiseError(null); }} onApply={applyOrganise} onClose={() => { setOrganiseOpen(false); setOrganisePreview(null); }} />}
			{hostBridge.isHosted && !hostSnapshot && <NewProjectDialog open={setupOpen} busy={setupBusy} error={setupError}
				sketchName={drawing && sketch && (sketch.id || hasStartCanvasContent(architecture)) ? sketch.name : undefined}
				sketchDetail={sketchBecomes}
				initialName={drawing && sketch?.id && !/^Sketch, /.test(sketch.name) && sketch.name !== 'Recovered drawing' ? sketch.name : undefined}
				onCreate={createProjectFromSetup} onClose={() => { if (!setupBusy) { setSetupOpen(false); } }} />}
			{hostBridge.isHosted && <SaveAllDialog open={saveAllOpen} fileNames={saveAllFiles} deferredFileNames={saveAllDeferredFiles} busy={saving} preview={saveAllPreview} error={saveAllError} review={saveAllChangeReview} recovery={recoveringRef.current} onRefreshPreview={() => {
				const files = recoveringRef.current;
				if (!files) { requestSaveAll(); return; }
				setSaveAllPreview(null);
				setSaveAllError(null);
				setSaving(true);
				hostBridge.post({ type: 'requestSaveAllPreview', files });
			}} onReviewConflicts={openConflictReviewFromSave} projectFiles={projectFileAdditions} includeProjectFiles={addProjectFiles} onToggleProjectFiles={toggleProjectFiles} onReviewFile={file => { setSaveAllOpen(false); openDraftSave(file); }} onApply={applySaveAll} onClose={() => { if (saving && recoveringRef.current) { return; } recoveringRef.current = undefined; setSaveAllOpen(false); }} />}
			{hostBridge.isHosted && <DraftSaveDialog open={saveDialogOpen} fileName={saveFileName} projectFiles={hostSnapshot ? projectSourceFiles(architecture) : undefined} contents={saveContents} busy={saving} preview={savePreview} error={saveError} review={draftChangeReview} onFileNameChange={setSaveFileName} onSelectProjectFile={selectDraftSaveProjectFile} onRefreshPreview={refreshDraftSavePreview} onReviewConflicts={openConflictReviewFromSave} onApply={applyHostDraftSave} onClose={() => setSaveDialogOpen(false)} />}
			{moduleRequest && <ModuleImport request={moduleRequest} taken={architecture.resources.filter(r => r.kind === 'module').map(r => r.terraformName ?? r.name)} onClose={() => setModuleProvider(undefined)} onImport={importModule} />}
			<ControlTips/>
		</div></MakeReal.Provider></TableContext.Provider></KanbanContext.Provider></PickProjectPage.Provider></LinkedPages.Provider></OpenDoc.Provider></OpenComments.Provider></AskAi.Provider></ExplainDesign.Provider>
		</InputContext.Provider></StudioTheme.Provider>
	);
}

/** Preview-only sample selection; the hosted webview always receives the project from the extension. */
function previewSample() {
	try { const sample = new URLSearchParams(location.search).get('sample') ?? (location.hash.match(/^#(hub-spoke|estate)$/)?.[1] ?? null); if (sample === 'hub-spoke') { return hubSpokeArchitecture(); } if (sample === 'estate') { return estateArchitecture(); } if (sample === 'globe') { return globeSampleArchitecture(); } if (sample === 'estate-large') { const copies = Number(new URLSearchParams(location.search).get('copies')) || 8; return fitResourceContainers(largeEstateArchitecture(Math.min(64, Math.max(1, copies)))); } } catch { /* Non-browser test environments use the default sample. */ }
	return loadStartCanvasDraft() ?? sampleArchitecture();
}
