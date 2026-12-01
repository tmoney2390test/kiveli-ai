
import { changePlanActivity } from '../src/lib/commitments';
import { authorizeReply } from '../src/features/chat/authorizeReply';
import { uploadConversationImage } from '../src/features/chat/uploadConversationImage';
import { useScopedChatState } from '../src/features/chat/useScopedChatState';
import { recoverPersistedReply } from '../src/features/chat/recoverPersistedReply';
import { useGroupTimelineRefresh } from '../src/features/chat/useGroupTimelineRefresh';
import { useGroupConversationLoad } from '../src/features/chat/useGroupConversationLoad';
import { useChatRequestScope } from '../src/features/chat/useChatRequestScope';
import { useConversationGallery } from '../src/features/chat/useConversationGallery';
import { ChatRecoveryNotice } from '../src/components/ChatRecoveryNotice';
import { WorldPulseConversationBanner } from '../src/components/WorldPulseConversationBanner';
import { queueServerPhotoOfferAcceptance, waitForPhotoOfferStatus } from '../src/lib/photoOfferOptimism';
import { loadPhotoOfferStatus } from '../src/lib/api/media';
import { createRealtimeChannel } from '../src/lib/realtimeChannel';
import { useTimelineReveal } from '../src/hooks/useTimelineReveal';
import { useChatInboxNavigation } from '../src/hooks/useChatInboxNavigation';
import { useChatQuickActions } from '../src/hooks/useChatQuickActions';
import { styles } from '../src/styles/groupChatStyles';
import { CatalogImage as Image } from '../src/components/CatalogImage';
import { emptyReplyDrafts, reduceReplyDrafts } from '../src/lib/replyStreaming';
import { useMessageRewrite } from '../src/hooks/useMessageRewrite';
import { useContextQuote } from '../src/hooks/useContextQuote';
import { ContextCostConfirmation } from '../src/components/settings/ContextCostConfirmation';
import { lazy, Suspense, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Alert,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { shouldKeepChatPinned } from "../src/lib/chatScroll";
import { useMobileChatKeyboardPin } from "../src/hooks/useMobileChatKeyboardPin";
import { ChatKeyboardFrame } from "../src/components/ChatKeyboardFrame";
import { ChatComposerFrame } from "../src/components/ChatComposerFrame";
import { shouldConsumeComposerEnter, shouldSendComposerOnEnter } from "../src/lib/composerKeyboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  Brain,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  FastForward,
  Flag,
  Heart,
  ImagePlus,
  Images,
  LockKeyhole,
  MapPin,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Upload,
  UsersRound,
  Volume2,
  X,
} from "lucide-react-native";
import { shouldGroupChatMessages } from "@together/domain/src/group-chat";
import { naturalizeCharacterActivity } from "@together/domain/src/character-language";
import {
  MESSAGE_CHARACTER_LIMIT,
  messageCharacterLimitError,
} from "@together/domain/src/message-limits";
import { CharacterAvatar, EmptyState, resolveCharacterPortraitSource } from '../src/components/ui';
import { CharacterMentionText } from '../src/components/CharacterMentionText';
import { CharacterProfilePreviewModal } from '../src/components/CharacterProfilePreviewModal';
import { ChatConversationRail } from '../src/components/ChatConversationRail';
import { ChatPhotoRequestCard } from '../src/components/media/ChatPhotoRequestCard';
import { ChatTypingIndicator } from '../src/components/ChatTypingIndicator';
import { ConnectionBanner } from '../src/components/ConnectionBanner';
import { ConversationOverflowMenu } from '../src/components/ConversationOverflowMenu';
import { ConversationMediaGalleryModal } from '../src/components/ConversationMediaGalleryModal';
import { FailedMessageRecovery } from '../src/components/FailedMessageRecovery';
import { FrostedSurface } from '../src/components/FrostedGlass';
import { JumpToLatestButton } from '../src/components/JumpToLatestButton';
import { ImageLightbox } from '../src/components/ImageLightbox';
import { MediaTile } from '../src/components/media/MediaTile';
import { MessageCharacterCounter } from '../src/components/MessageCharacterCounter';
import { MessageActionSheet, type MessageActionDefinition } from '../src/components/MessageActionSheet';
import { MessageQuickActions } from '../src/components/MessageQuickActions';
import type { ChatQuickAction } from '../src/lib/chatQuickActions';
import { CopyToast, MemorySavedToast } from '../src/components/MemorySavedToast';
import { useRememberedMessages } from '../src/hooks/useRememberedMessages';
import { MobileChatContextCard } from '../src/components/MobileChatContextCard';
import { MobileChatMediaHeader } from '../src/components/MobileChatMediaHeader';
import { PhotoSharingPaywallModal } from '../src/components/PhotoSharingPaywallModal';
import { VoiceNotePurchaseModal } from '../src/components/VoiceNotePurchaseModal';
import { PlanSelection } from "../src/components/PlanSelection";
import { GroupManagementModal } from "../src/components/GroupManagementModal";
import { GroupChatSettingsModal } from "../src/components/GroupChatSettingsModal";
import { ConversationTimelineSkeleton } from "../src/components/ConversationTimelineSkeleton";
import { ApiError } from '../src/lib/api/transport';
import { deleteConversationAttachment, removePendingAttachment } from '../src/lib/api/multimodal';
import { confirmConversationAction, createSharedPlan, dismissConversationAction, managePlan } from '../src/lib/api/plans';
import { type GroupDialogueEvent, loadGroupDetail, manageGroup, sendGroupDialogue } from '../src/lib/api/groups';
import { manageMedia } from '../src/lib/api/media';
import { manageConversation, setConversationPinned, setMessageFavorite } from '../src/lib/api/conversations';
import { meetCompanion } from '../src/lib/api/companions';
import { quoteVoiceNote, refreshVoiceNote, requestVoiceNote, type VoiceNoteQuote } from '../src/lib/api/voice';
import { VoiceNoteInline } from '../src/features/chat/components/VoiceMessage';
import { mutateMemory, rememberMessage } from '../src/lib/api/memory';
import { ReportMessageModal } from "../src/components/ReportMessageModal";
import { characterAssets } from "../src/assets";
import { locationImageSource } from "../src/lib/locationImageSource";
import { endPlanExperience, getPlanExperience, joinCommitment, switchPlanExperience } from "../src/lib/commitments";
import { activePlanForGroup, collapsePlanTimelineEvents, isPlanLifecycleDividerEvent, joinablePlanForGroup, planActionAvailability, planLifecycleDividerLabel, shouldShowPlanTimelineEvent } from "../src/lib/planActions";
import type { PlanOption, PlanTimingSelection } from "../src/lib/plans";
import { createClientRequestId } from "../src/lib/requestId";
import { messageRenderKey, reconcileMessages } from "../src/lib/messageReconciliation";
import { chatErrorPresentation } from "../src/lib/chatErrorPresentation";
import { dialogueFailureMayHavePersisted, latestUnansweredDialogueRequest, staleDialogueReplayDelay } from "../src/lib/dialogueRecovery";
import { isConversationPinned, MESSAGES_INBOX_ROUTE, preferNewerReadState } from "../src/lib/messageInbox";
import { chatAdvancedSincePosition, clearChatScrollPosition, newestChatTimestamp, readChatScrollPosition, restoredChatOffset, saveChatScrollPosition, shouldRestoreChatScrollPosition, type ChatScrollPosition } from "../src/lib/chatNavigationState";
import { firstUnreadMessageId } from "../src/lib/chatUnreadWindow";
import { chatMessageTypography, resolveChatBubbleColors } from "../src/lib/chatSettings";
import { chatBubbleColorHex, chatBubbleTextColor, type ChatBubbleColor } from "@together/domain/src/chat-appearance";
import { mergeGroupDetailRefresh, mergeGroupMedia } from "../src/lib/groupDetailReconciliation";
import {
  cacheCompleteGroupDetail,
  cacheGroupDetailSummary,
  groupDetailCacheGeneration,
  markCachedGroupRead,
  hideCachedGroupPhotoOffer,
  mergeGroupStreamMessage,
  readCachedGroupDetail,
  restoreCachedGroupPhotoOffer,
} from "../src/lib/groupDetailCache";
import { confirmAction } from "../src/lib/dialogs";
import {
  cleanupNormalizedImage,
  type NormalizedUserImage,
  normalizeUserImage,
  userImagePickerOptions,
} from "../src/lib/imageUploads";
import { photoUploadPresentation, type PhotoUploadPhase } from "../src/lib/photoUploadPresentation";
import {
  groupMediaNeedsRefresh,
  groupHandoffLabel,
  groupRecipientRequest,
  groupReplyAuthorLabel,
  groupTimelineDayLabel,
  groupWelcomePrompts,
  type GroupRecipientSelection,
} from "../src/lib/groupChatPresentation";
import { mergeDictationTranscript } from "../src/lib/dictation";
import { privateStoredImageSource, privateStoredPreviewSource } from "../src/lib/mediaImageSource";
import { mergeGeneratedMediaCollections, missingMediaIds } from "../src/lib/mediaReconciliation";
import { chatMediaGalleryItems } from "../src/lib/chatMediaGallery";
import { presentMemoryText } from "../src/lib/memoryPresentation";
import { mediaWithoutActivePhotoOffer, photoMediaForOffer, visibleChatPhotoMedia } from "../src/lib/photoRequestPresentation";
import { groupPhotoRequestText } from "../src/lib/groupPhotoRequest";
import { mediaOfferActionBusy } from "../src/lib/mediaOfferBusy";
import { declinedPhotoReplyAnchor, declinedPhotoReplayText } from '../src/lib/photoOfferOptimism';
import { clearPhotoDecline, photoDeclineHandoffKey, readPhotoDecline, rememberPhotoDecline, settlePhotoDecline, startPhotoDeclineReply } from '../src/lib/photoDeclineHandoff';
import { spicyUnavailableCopy } from "../src/lib/mediaMomentPicker";
import { characterCatalogForWorld, characterResidentWorld } from "../src/lib/place";
import type { FeaturedCompanion } from "../src/lib/featuredCompanions";
import { placeHoursStatus } from "../src/lib/placeHours";
import { latestConversationHeaderImage } from "../src/lib/chatHeaderMedia";
import { hasCoherentConversationTimeline } from "../src/lib/conversationTimelineVisibility";
import { newGroupPrefillHref } from "../src/lib/groupInvite";
import { canContinueMessage, isMessageFavorite, isVisibleChatMessage } from "../src/lib/messageActions";
import { handlePhotoSharingTap } from "../src/lib/photoSharing";
import { subscriptionHref } from "../src/lib/subscriptionPresentation";
import { groupConversationWebHref, mediaViewerHref, navigateLocalRouteOnWeb } from "../src/lib/conversationNavigation";
import { supabase } from "../src/lib/supabase";
import {
  hideVoiceNoteConfirmation,
  isVoiceNoteConfirmationHidden,
} from "../src/lib/voiceNoteConfirmation";
import { useTogether } from "../src/store/useTogether";
import { useAuth } from "../src/hooks/useAuth";
import { useNetworkStatus } from "../src/providers/NetworkStatusProvider";
import { usePersistentMessageDraft } from "../src/hooks/usePersistentMessageDraft";
import {
  type ChatDictationPhase,
  useChatDictation,
} from "../src/hooks/useChatDictation";
import { colors } from "../src/theme";
import { DailyMessageAllowanceNotice } from "../src/components/DailyMessageAllowanceNotice";
import { isDailyMessageAllowanceExhausted } from "../src/lib/dailyMessageAllowance";
import type {
  ConversationAttachment,
  GeneratedMedia,
  ConversationAction,
  ConversationEvent,
  GroupDetail,
  GroupParticipant,
  Location,
  MediaOffer,
  Message,
  MessageReaction,
  SharedPlan,
  Snapshot,
} from "../src/types";

type GroupTimelineItem =
  | { kind: "message"; value: Message }
  | { kind: "action"; value: ConversationAction }
  | { kind: "event"; value: ConversationEvent };
type PendingGroupImage=NormalizedUserImage&{requestId:string};
// Group turns hold a four-minute server lease, longer than direct dialogues.
const GROUP_STALE_REPLAY_AFTER_MS=245_000;

function navigateGroupSurface(href:string,mode:"push"|"replace"="push"){
  if(Platform.OS==="web"&&navigateLocalRouteOnWeb(href,mode))return;
  if(mode==="replace")router.replace(href as never);else router.push(href as never);
}

const PlanActivityPicker = lazy(() => import('../src/components/PlanActivityPicker').then(module => ({ default: module.PlanActivityPicker })));

export default function GroupChatScreen() {
  const openMessagesInbox = useChatInboxNavigation();
  const params = useLocalSearchParams<{
      id?: string;
      details?: string;
      settings?: string;
      plan?: string;
      location?: string;
      activity?: string;
      switchPlanId?: string;
      sharePhoto?: string;
      draft?: string;
    }>(),
    { width } = useWindowDimensions(),
    snapshot = useTogether((state) => state.snapshot),
    snapshotLoading = useTogether((state) => state.loading),
    refresh = useTogether((state) => state.refresh),
    setSnapshot = useTogether((state) => state.setSnapshot),
    upsertConversation = useTogether((state) => state.upsertConversation),
    pendingDialogues = useTogether((state) => state.pendingDialogues),
    beginPendingDialogue = useTogether((state) => state.beginPendingDialogue),
    finishPendingDialogue = useTogether((state) => state.finishPendingDialogue),
    consumeDailyMessageAllowance = useTogether((state) => state.consumeDailyMessageAllowance),
    exhaustDailyMessageAllowance = useTogether((state) => state.exhaustDailyMessageAllowance);
  const screenInsets=useSafeAreaInsets();
  const [floatingComposerHeight,setFloatingComposerHeight]=useState(110);
  const{session,loading:authLoading}=useAuth(),{online,phase:connectionPhase}=useNetworkStatus();
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || !params.id || window.location.pathname !== "/group-chat") return;
    const destination = new URL(window.location.href);
    destination.pathname = "/chat";
    destination.searchParams.set("group", "1");
    window.history.replaceState({}, "", `${destination.pathname}${destination.search}${destination.hash}`);
  }, [params.id]);
  const [replyDrafts,setReplyDrafts]=useState(emptyReplyDrafts);
  const currentComposer=useRef('');
  const completedPrimaryRequests=useRef(new Set<string>());
  const chatScope=useChatRequestScope(session?.user.id,snapshot?.activeContinuity?.id,params.id);
  const photoDeclineKey=photoDeclineHandoffKey(session?.user.id,snapshot?.activeContinuity?.id,params.id);
  const groupCacheScope = `${session?.user.id??"anonymous"}:${snapshot?.activeContinuity?.id??"default"}`;
  const initialGroupCache = useMemo(()=>params.id?readCachedGroupDetail(groupCacheScope,params.id):undefined,[groupCacheScope,params.id]);
  const [detailState,setDetail]=useScopedChatState<GroupDetail|null>(chatScope,initialGroupCache?.detail??null);
  const [loading,setLoading]=useScopedChatState(chatScope,!initialGroupCache?.complete);
  const [error,setError]=useScopedChatState(chatScope,"");
  const [groupLoadAttempt,setGroupLoadAttempt]=useState(0),
    [input, setInput] = useState(""),
    [pendingImage, setPendingImage] = useState<PendingGroupImage | null>(
      null,
    ),
    [activeVoiceId, setActiveVoiceId] = useState<string | null>(null),
    [typing, setTyping] = useState<Array<{ id: string; name: string }>>([]),
    [replyTo, setReplyTo] = useState<Message | null>(null),
    [recipientSelection, setRecipientSelection] = useState<GroupRecipientSelection>("automatic"),
    [showDetails, setShowDetails] = useState(params.details === "1" && params.settings !== "1"),
    [showChatSettings,setShowChatSettings]=useState(params.settings === "1"),
    [showChatMedia,setShowChatMedia]=useState(false),
    [showGroupMenu, setShowGroupMenu] = useState(false),
    [characterPreview,setCharacterPreview]=useState<FeaturedCompanion|null>(null),
    [favoriteBusy, setFavoriteBusy] = useState(false),
    [pinBusy, setPinBusy] = useState(false),
    [showJumpToLatest,setShowJumpToLatest]=useState(false),
    [contextParticipantId, setContextParticipantId] = useState<string | null>(
      null,
    ),
    [showSendConnectionNotice,setShowSendConnectionNotice]=useState(false),
    [memorySavedNotice,setMemorySavedNotice]=useState<{id:number;name:string;characterSlug:string}|null>(null),
    [copyNotice,setCopyNotice]=useState<number|null>(null),
    [sending, setSending] = useScopedChatState(chatScope,false),
    [stoppingTurn, setStoppingTurn] = useState(false),
    [olderLoading,setOlderLoading]=useState(false);
  const [showPhotoMenu,setShowPhotoMenu]=useScopedChatState(chatScope,false);
  const [showPhotoPaywall,setShowPhotoPaywall]=useScopedChatState(chatScope,false);
  const [photoUploadPhase,setPhotoUploadPhase]=useScopedChatState<PhotoUploadPhase>(chatScope,'idle');
  const [photoSubjects,setPhotoSubjects]=useScopedChatState<string[]>(chatScope,[]);
  const [photoDescription,setPhotoDescription]=useScopedChatState(chatScope,'');
  const [photoSpicyUnlocked,setPhotoSpicyUnlocked]=useScopedChatState(chatScope,false);
  const [photoMenuError,setPhotoMenuError]=useScopedChatState(chatScope,'');
  const [photoRequestBusy,setPhotoRequestBusy]=useScopedChatState(chatScope,false);
  const [showPlans,setShowPlans]=useScopedChatState(chatScope,false);
  const [switchPlanId,setSwitchPlanId]=useScopedChatState<string|null>(chatScope,null);
  const [pendingGroupActionId,setPendingGroupActionId]=useScopedChatState<string|null>(chatScope,null);
  const [busy,setBusy]=useScopedChatState(chatScope,false);
  const [mediaOfferBusy,setMediaOfferBusy]=useScopedChatState<string|null>(chatScope,null);
  const [planActionBusyId,setPlanActionBusyId]=useScopedChatState<string|null>(chatScope,null);
  const [declinedPhotoReply,setDeclinedPhotoReply]=useScopedChatState<{offer:MediaOffer;dismissed:MediaOffer;queuedAt:number}|null>(chatScope,null);
  const {media:loadedGalleryMedia,attachments:loadedGalleryAttachments,loading:galleryLoading,error:galleryError,load:loadChatGallery}=useConversationGallery({scope:chatScope,conversationId:params.id,visible:showChatMedia});
  const cachedRouteDetail = params.id
    ? readCachedGroupDetail(groupCacheScope, params.id)
    : undefined;
  const detail = detailState?.conversation.id === params.id
    ? detailState
    : cachedRouteDetail?.detail ?? null;
  const latestKnownGroupAt=newestChatTimestamp(
    snapshot?.conversations.find((item)=>item.id===params.id)?.last_message_at,
    detail?.conversation.last_message_at,detail?.messages.at(-1)?.created_at);
  const declinedOfferId=readPhotoDecline(photoDeclineKey)?.offer.id;
  const visibleMediaOffers=(detail?.mediaOffers??[]).filter((offer)=>offer.id!==declinedOfferId);
  const rememberedMessages=useRememberedMessages({
    userId:session?.user.id,
    continuityId:snapshot?.activeContinuity?.id,
    conversationId:detail?.conversation.id,
    messages:detail?.messages??[],
    enabled:snapshot?.entitlements?.entitlement_keys?.includes('memory_manual_control')===true,
  });
  const quickActionPreference=useChatQuickActions(session?.user.id,detail?.conversation.id,'group',detail?.conversation.metadata?.chatQuickActions,detail?.conversation.metadata?.chatQuickActionsVersion);
  const pendingDialogue=params.id?pendingDialogues[params.id]:undefined;
  const messageRewrite=useMessageRewrite({profile:snapshot?.profile,userId:session?.user.id,conversation:detail?.conversation,messages:detail?.messages??[],pending:sending||Boolean(pendingDialogue),onMessage:(message)=>setDetail(current=>current?{...current,messages:reconcileMessages(current.messages,[message])}:current),onError:setError,onFinished:()=>{void refresh();}});
  const replyPending=sending||Boolean(pendingDialogue)||messageRewrite.busy;
  const photoSharingEntitled=Platform.OS !== 'ios' && snapshot?.entitlements?.entitlement_keys?.includes("photo_sharing")===true;
  const dailyMessageExhausted=isDailyMessageAllowanceExhausted(snapshot?.dailyMessageAllowance);
  const subscriptionReturnTo=params.id?`/group-chat?id=${encodeURIComponent(params.id)}`:"/messages";
  const creditsSubscriptionHref=subscriptionHref({intent:"credits",returnTo:subscriptionReturnTo});
  const photoSharingSubscriptionHref=subscriptionHref({intent:"photo_sharing",returnTo:`${subscriptionReturnTo}${subscriptionReturnTo.includes("?")?"&":"?"}sharePhoto=1`});
  const clearStoredDraft=usePersistentMessageDraft({userId:session?.user.id,conversationId:params.id,kind:"group",value:input,setValue:setInput,routeDraft:params.draft});
  currentComposer.current=input;
  const [showActivities,setShowActivities]=useScopedChatState(chatScope,false);
  const activityRequestRef=useRef<{activity:string;requestId:string}|null>(null);
  const planRequestIdRef=useMemo(()=>({current:createClientRequestId()}),[chatScope]);
  const abortRef = useRef<AbortController | null>(null),
    backgroundDialogueController=useRef<AbortController|null>(null),
    recipientConversationRef = useRef<string | null>(null),
    lastSendRef = useRef<{ text: string; startedAt: number } | null>(null),
    pendingPhotoMessageRequestRef=useRef<string|null>(null),
    pendingPhotoOptimisticMessageIdRef=useRef<string|null>(null),
    pendingImageRef=useRef<PendingGroupImage|null>(null),
    freshRequestIdRef = useRef(createClientRequestId()),
    mediaRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    detailRef=useRef<GroupDetail|null>(null),
    scrollRef = useRef<FlatList<GroupTimelineItem> | null>(null),
    contentHeightRef=useRef(0),
    viewportHeightRef=useRef(0),
    pendingScrollRestore=useRef<ChatScrollPosition|null>(null),
    scrollPositionAtOpen=useRef<ChatScrollPosition|null>(null),
    prependHeightRef=useRef<number|null>(null),
    bottomAlignedConversation = useRef<string | null>(null),
    keepPinnedToBottom = useRef(true),
    forcePinnedUntil = useRef(0),
    initialBottomPinConversation = useRef<string | null>(null),
    initialBottomPinReleaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    bottomPinSettleTimers = useRef(new Set<ReturnType<typeof setTimeout>>()),
    observedPendingRequest = useRef<string | null>(null),
    staleGroupReplayAttempts = useRef(new Set<string>()),
    replayPersistedGroupDialogueRef = useRef<(message: Message) => void>(() => undefined);
  const loadedGroupRef = useMemo(()=>({current:null as string|null}),[chatScope]);
  useLayoutEffect(()=>{
    if(abortRef.current!==backgroundDialogueController.current)abortRef.current?.abort();
    abortRef.current=null;backgroundDialogueController.current=null;
    setSending(false);setTyping([]);setReplyDrafts(emptyReplyDrafts());setOlderLoading(false);
    setPhotoUploadPhase('idle');setPendingImage(null);setPhotoRequestBusy(false);
    pendingPhotoMessageRequestRef.current=null;pendingPhotoOptimisticMessageIdRef.current=null;
    lastSendRef.current=null;
    return()=>{if(abortRef.current!==backgroundDialogueController.current)abortRef.current?.abort();abortRef.current=null;backgroundDialogueController.current=null;};
  },[chatScope]);
  const groupSnapshotReady=Boolean(snapshot?.activeContinuity?.id)&&(!snapshotLoading||loadedGroupRef.current===params.id);
  const groupTimelineReady=hasCoherentConversationTimeline({
    activeConversationId:params.id,
    loadedConversationId:loadedGroupRef.current,
    hasCompleteCachedTimeline:cachedRouteDetail?.complete===true,
  });
  const timelineReveal=useTimelineReveal(params.id??'group',groupTimelineReady);
  const resumedSharePhoto=useRef<string|null>(null);
  const unreadWindow=useRef<{conversationId:string|null;lastReadAt:string|null;openedAt:string}>({conversationId:null,lastReadAt:null,openedAt:new Date().toISOString()});
  const planLaunchHandledRef = useRef<string | null>(null);
  useEffect(()=>{detailRef.current=detail;},[detail]);
  useEffect(()=>{pendingImageRef.current=pendingImage;},[pendingImage]);
  useEffect(()=>{
    if(params.sharePhoto!=="1"||!params.id||resumedSharePhoto.current===params.id)return;
    resumedSharePhoto.current=params.id;
    void refresh().then(()=>{
      const entitled=useTogether.getState().snapshot?.entitlements?.entitlement_keys?.includes("photo_sharing")===true;
      if(entitled)setShowPhotoMenu(true);else setShowPhotoPaywall(true);
      router.setParams({sharePhoto:undefined});
    });
  },[params.id,params.sharePhoto,refresh]);
  if(params.id&&unreadWindow.current.conversationId!==params.id){
    const source=snapshot?.conversations.find((conversation)=>conversation.id===params.id)??detail?.conversation;
    unreadWindow.current={conversationId:params.id,lastReadAt:source?.last_read_at??null,openedAt:new Date().toISOString()};
  }
  useEffect(()=>()=>cleanupNormalizedImage(pendingImageRef.current?.uri),[]);
  useEffect(() => {
    if (!params.id) {
      setDetail(null);
      setLoading(false);
      return;
    }
    const cached = readCachedGroupDetail(groupCacheScope, params.id);
    setDetail((current) =>
      current?.conversation.id === params.id
        ? current
        : cached?.detail ?? null
    );
    setLoading(!cached?.complete);
  }, [groupCacheScope, params.id]);
  useEffect(() => {
    if (!detailState || detailState.conversation.id !== params.id) return;
    if (loadedGroupRef.current === params.id) {
      cacheCompleteGroupDetail(groupCacheScope, detailState);
    } else {
      cacheGroupDetailSummary(groupCacheScope, detailState);
    }
  }, [detailState, groupCacheScope, params.id]);
  useEffect(()=>{
    const current=detailState?.conversation;
    if(!current||current.id!==params.id)return;
    const cached=snapshot?.conversations.find((item)=>item.id===current.id);
    if(cached?.last_message_at===current.last_message_at&&cached?.last_message_preview===current.last_message_preview&&cached?.last_message_role===current.last_message_role)return;
    upsertConversation(current);
  },[detailState?.conversation.id,detailState?.conversation.last_message_at,detailState?.conversation.last_message_preview,detailState?.conversation.last_message_role,params.id,snapshot?.conversations,upsertConversation]);
  useEffect(()=>{if(connectionPhase==='online')setShowSendConnectionNotice(false);},[connectionPhase]);
  useEffect(()=>{setShowSendConnectionNotice(false);setMemorySavedNotice(null);setCopyNotice(null);setShowChatMedia(false);},[params.id]);
  const beginInitialBottomPin=useCallback((conversationId:string)=>{
    if(initialBottomPinReleaseTimer.current)clearTimeout(initialBottomPinReleaseTimer.current);
    initialBottomPinReleaseTimer.current=null;
    initialBottomPinConversation.current=conversationId;
    keepPinnedToBottom.current=true;
  },[]);
  const cancelInitialBottomPin=useCallback(()=>{
    if(initialBottomPinReleaseTimer.current)clearTimeout(initialBottomPinReleaseTimer.current);
    initialBottomPinReleaseTimer.current=null;
    initialBottomPinConversation.current=null;
  },[]);
  const settleInitialBottomPin=useCallback((conversationId:string)=>{
    if(initialBottomPinConversation.current!==conversationId)return;
    if(initialBottomPinReleaseTimer.current)clearTimeout(initialBottomPinReleaseTimer.current);
    initialBottomPinReleaseTimer.current=setTimeout(()=>{
      if(initialBottomPinConversation.current!==conversationId)return;
      scrollRef.current?.scrollToEnd({animated:false});
      initialBottomPinConversation.current=null;
      initialBottomPinReleaseTimer.current=null;
      forcePinnedUntil.current=Date.now()+600;
      keepPinnedToBottom.current=true;
    },180);
  },[]);
  const settleGroupAtBottom=useCallback((animated=false)=>{
    keepPinnedToBottom.current=true;
    forcePinnedUntil.current=Date.now()+1_400;
    setShowJumpToLatest(false);
    for(const delay of [0,32,96,220,480,900]){
      const timer=setTimeout(()=>{
        bottomPinSettleTimers.current.delete(timer);
        scrollRef.current?.scrollToEnd({animated:animated&&delay===0});
      },delay);
      bottomPinSettleTimers.current.add(timer);
    }
  },[]);
  const prepareConversationScroll=useCallback((conversationId:string)=>{
    bottomAlignedConversation.current=null;
    const saved=readChatScrollPosition(conversationId);
    scrollPositionAtOpen.current=saved;
    if(shouldRestoreChatScrollPosition(saved,96,latestKnownGroupAt)){
      cancelInitialBottomPin();
      pendingScrollRestore.current=saved;
      keepPinnedToBottom.current=false;
      setShowJumpToLatest(true);
      return;
    }
    pendingScrollRestore.current=null;
    beginInitialBottomPin(conversationId);
    setShowJumpToLatest(false);
  },[beginInitialBottomPin,cancelInitialBottomPin,latestKnownGroupAt]);
  const pinLatestForMobileKeyboard=useCallback(()=>{
    if(width>=720||!params.id||!keepPinnedToBottom.current)return;
    keepPinnedToBottom.current=true;
    forcePinnedUntil.current=Date.now()+1_400;
    setShowJumpToLatest(false);
    scrollRef.current?.scrollToEnd({animated:false});
  },[params.id,width]);
  const onMobileComposerFocus=useMobileChatKeyboardPin(width<720,pinLatestForMobileKeyboard);
  const {refresh:refreshGroupDelta,loadOlder:loadOlderMessages}=useGroupTimelineRefresh({
    scope:chatScope,conversationId:params.id,detail,setDetail,setOlderLoading,
    onBeforePrepend:()=>{prependHeightRef.current=contentHeightRef.current;},
    onPrependFailed:()=>{prependHeightRef.current=null;},onError:setError,
  });
  useEffect(()=>{
    if(pendingDialogue?.clientRequestId){observedPendingRequest.current=pendingDialogue.clientRequestId;return;}
    if(!observedPendingRequest.current)return;
    observedPendingRequest.current=null;
    const timer=setTimeout(()=>void refreshGroupDelta(),120);
    return()=>clearTimeout(timer);
  },[pendingDialogue?.clientRequestId,refreshGroupDelta]);
  const recoverInterruptedGroupDialogue=async(clientRequestId:string,optimisticId:string):Promise<boolean>=>{
    const conversationId=params.id;if(!conversationId)return false;
    const isCurrent=chatScope.capture();
    const recovered=await recoverPersistedReply({requestId:clientRequestId,isCurrent,
      load:()=>loadGroupDetail(conversationId,{messageLimit:30,timeoutMs:20_000}),messages:(page)=>page.messages});
    if(!isCurrent()||recovered.status==='cancelled')return false;
    const next=recovered.latest;
    if(next&&(recovered.status==='recovered'||next.messages.some((message)=>message.role==='user'&&message.client_request_id===clientRequestId))){
      loadedGroupRef.current=conversationId;
      setDetail((current)=>mergeGroupDetailRefresh(current,next,optimisticId?[optimisticId]:[]));
    }
    if(recovered.status==='recovered')setError('');
    return recovered.status==='recovered';
  };
  useEffect(()=>{
    if(!detail||loadedGroupRef.current!==params.id||!groupTimelineReady||replyPending||!online||connectionPhase!=='online')return;
    const unanswered=latestUnansweredDialogueRequest(detail.messages),requestId=unanswered?.client_request_id;
    if(!unanswered||!requestId||unanswered.attachments?.length||unanswered.content==='[Photo]'||staleGroupReplayAttempts.current.has(requestId)||
      detail.reactions.some((reaction)=>reaction.message_id===unanswered.id))return;
    const directDelay=staleDialogueReplayDelay(unanswered);
    const createdAt=Date.parse(unanswered.created_at);
    const delay=directDelay===null?null:Math.max(directDelay,createdAt+GROUP_STALE_REPLAY_AFTER_MS-Date.now(),0);
    if(delay===null)return;
    const timer=setTimeout(()=>{
      if(staleGroupReplayAttempts.current.has(requestId))return;
      staleGroupReplayAttempts.current.add(requestId);
      replayPersistedGroupDialogueRef.current(unanswered);
    },delay+100);
    return()=>clearTimeout(timer);
  },[connectionPhase,detail,groupTimelineReady,online,params.id,replyPending]);
  useGroupConversationLoad({
    scope:chatScope,cacheScope:groupCacheScope,conversationId:params.id,
    ready:!authLoading&&Boolean(session)&&groupSnapshotReady,attempt:groupLoadAttempt,connectionPhase,
    loadedConversation:loadedGroupRef,setDetail,setLoading,setError,
    onInitialDetail:(conversationId,next)=>{
      const saved=scrollPositionAtOpen.current;
      scrollPositionAtOpen.current=null;
      if(!saved||!chatAdvancedSincePosition(saved,next.messages.at(-1)?.created_at))return;
      pendingScrollRestore.current=null;
      bottomAlignedConversation.current=null;
      clearChatScrollPosition(conversationId);
      beginInitialBottomPin(conversationId);
    },
    onRead:async(conversationId)=>{
      const isCurrent=chatScope.capture();
      const {last_read_at}=await manageGroup<{last_read_at:string}>({action:'read',conversationId});
      if(!isCurrent())return;
      markCachedGroupRead(groupCacheScope,conversationId,last_read_at);
      const current=useTogether.getState().snapshot?.conversations.find((item)=>item.id===conversationId);
      if(current)upsertConversation(preferNewerReadState(current,{...current,last_read_at,unread:false,unread_count:0}));
      setDetail((value)=>value?.conversation.id===conversationId
        ? {...value,conversation:preferNewerReadState(value.conversation,{...value.conversation,last_read_at,unread:false,unread_count:0})}
        : value);
    },
    retry:()=>setGroupLoadAttempt(value=>value+1),prepareScroll:prepareConversationScroll,
  });
  useFocusEffect(useCallback(() => {
    if (!params.id || loading || detail?.conversation.id!==params.id || loadedGroupRef.current!==params.id) return;
    void refreshGroupDelta();
    // Realtime delivery can pause in a backgrounded Safari tab or after a
    // connection handoff. Keep an open group caught up without a page reload.
    const catchUp=setInterval(()=>{
      if(AppState.currentState==='active'&&
        (typeof document==='undefined'||document.visibilityState==='visible'))
        void refreshGroupDelta();
    },15_000);
    return () => {
      clearInterval(catchUp);
      if (mediaRefreshTimer.current) clearTimeout(mediaRefreshTimer.current);
      if (initialBottomPinReleaseTimer.current) clearTimeout(initialBottomPinReleaseTimer.current);
      for(const timer of bottomPinSettleTimers.current)clearTimeout(timer);
      bottomPinSettleTimers.current.clear();
    };
  }, [detail?.conversation.id,loading,params.id,prepareConversationScroll,refreshGroupDelta]));
  useEffect(() => {
    if (!params.id) return;
    const refreshDetail = () => {
      if (mediaRefreshTimer.current) clearTimeout(mediaRefreshTimer.current);
      mediaRefreshTimer.current = setTimeout(() => {
        void refreshGroupDelta();
      }, 140);
    };
    const channel = createRealtimeChannel(supabase, `group-media:${params.id}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_generated_media",
        filter: `conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_media_offers",
        filter: `conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_messages",
        filter: `conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_message_reactions",
        filter: `conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_conversation_actions",
        filter: `conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_conversation_events",
        filter: `conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_shared_plans",
        filter: `source_conversation_id=eq.${params.id}`,
      }, refreshDetail)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "together_plan_participant_responses",
      }, refreshDetail)
      .subscribe();
    return () => {
      if (mediaRefreshTimer.current) clearTimeout(mediaRefreshTimer.current);
      void supabase.removeChannel(channel);
    };
  }, [params.id,refreshGroupDelta]);
  const mediaNeedsRefresh = groupMediaNeedsRefresh(
    detail?.generatedMedia ?? [],
    detail?.mediaOffers ?? [],
  );
  useEffect(() => {
    if (!params.id || !mediaNeedsRefresh || !online) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt=0,consecutiveFailures=0;
    const poll = () => {
      timer = setTimeout(() => {
        if (AppState.currentState !== 'active' || typeof document !== 'undefined' && document.visibilityState === 'hidden') { poll(); return; }
        const ids=(detailRef.current?.generatedMedia??[]).filter((item)=>item.status==='queued'||item.status==='generating'||(item.status==='ready'&&!item.signed_url)).map((item)=>item.id).slice(0,20);
        if(!ids.length)return;
        void manageMedia<{media:GeneratedMedia[]}>({action:'batch_status',mediaIds:ids}).then((next) => {
          consecutiveFailures=0;
          if (!cancelled) setDetail((current)=>{
            if(!current)return current;
            const missing=new Set(missingMediaIds(ids,next.media));
            const merged=mergeGroupMedia(current,next.media);
            if(!missing.size)return merged;
            return{...merged,generatedMedia:merged.generatedMedia.filter((item)=>!missing.has(item.id)),mediaOffers:(merged.mediaOffers??[]).filter((offer)=>!offer.generated_media_id||!missing.has(offer.generated_media_id))};
          });
        }).catch(() => {consecutiveFailures+=1;}).finally(() => {
          if (!cancelled){attempt+=1;poll();}
        });
      }, consecutiveFailures ? Math.min(30_000, 3_000 * 2 ** Math.min(consecutiveFailures, 3)) : Math.min(10_000,2_000+attempt*1_500));
    };
    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [mediaNeedsRefresh, params.id, online, connectionPhase]);
  useEffect(() => {
    if (!params.id || bottomAlignedConversation.current !== params.id ||
      (initialBottomPinConversation.current!==params.id&&!keepPinnedToBottom.current&&forcePinnedUntil.current<=Date.now())) return;
    const timer = setTimeout(() => {
      if (initialBottomPinConversation.current===params.id||keepPinnedToBottom.current||forcePinnedUntil.current>Date.now()) {
        scrollRef.current?.scrollToEnd({ animated: initialBottomPinConversation.current!==params.id });
      }
    }, 30);
    return () => clearTimeout(timer);
  }, [detail?.messages.length, params.id, typing.length]);
  const participantById = useMemo(
    () =>
      new Map(
        (detail?.participants ?? []).map((
          participant,
        ) => [participant.character_instance_id, participant]),
      ),
    [detail?.participants],
  );
  const messageById=useMemo(()=>new Map((detail?.messages??[]).map((message)=>[message.id,message])),[detail?.messages]);
  const participantIds = useMemo(
    () => (detail?.participants ?? []).map((participant) =>
      participant.character_instance_id
    ),
    [detail?.participants],
  );
  const contextPricing=useContextQuote({userId:session?.user.id,activationId:(detail?.conversation.metadata?.chatPreferences as {contextCostActivationId?:string}|undefined)?.contextCostActivationId,preference:(detail?.conversation.metadata?.chatPreferences as {contextPreference?:string}|undefined)?.contextPreference,draft:{conversationId:detail?.conversation.id,message:input,mentionedCharacterInstanceIds:mentionedParticipants(input,detail?.participants??[]),replyToMessageId:replyTo?.id,...groupRecipientRequest(recipientSelection,participantIds)},revision:JSON.stringify([detail?.conversation.metadata?.chatPreferences,detail?.messages.at(-1)?.id,participantIds]),paused:replyPending,hasPendingPhoto:Boolean(pendingImage)});
  const manualSpeaker = recipientSelection !== "automatic" &&
      recipientSelection !== "everyone"
    ? recipientSelection
    : null;
  useEffect(() => {
    if (!detail) return;
    const conversationChanged = recipientConversationRef.current !==
      detail.conversation.id;
    const selectedParticipantMissing = recipientSelection !== "automatic" &&
      recipientSelection !== "everyone" &&
      !participantIds.includes(recipientSelection);
    if (!conversationChanged && !selectedParticipantMissing) return;
    recipientConversationRef.current = detail.conversation.id;
    setRecipientSelection(
      detail.settings.responseMode === "choose_speaker"
        ? participantIds[0] ?? "automatic"
        : "automatic",
    );
  }, [detail, participantIds, recipientSelection]);
  const mentionCharacters=useMemo<FeaturedCompanion[]>(()=>{
    const worldId=detail?.conversation.group_world_id;
    return snapshot&&worldId
      ?characterCatalogForWorld(snapshot,worldId).map(({template,version})=>({...template,together_character_versions:version}))
      :[];
  },[detail?.conversation.group_world_id,snapshot]);
  const mentionQuery = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(input)?.[1]
    ?.toLocaleLowerCase();
  const mentionOptions = mentionQuery === undefined
    ? []
    : (detail?.participants ?? []).filter((participant) =>
      participant.together_character_instances.together_character_templates.name
        .toLocaleLowerCase().startsWith(mentionQuery)
    ).slice(0, 5);
  const groupPlans = detail?.sharedPlans ?? [];
  const activeGroupPlan = detail ? activePlanForGroup(groupPlans, detail.conversation.id) : null;
  useEffect(()=>{setShowActivities(false);activityRequestRef.current=null;},[detail?.conversation.id,activeGroupPlan?.id]);
  const joinableGroupPlan = detail ? joinablePlanForGroup(groupPlans, detail.conversation.id) : null;
  const waitingGroupPlan = detail
    ? groupPlans.filter((plan) =>
      plan.source_conversation_id === detail.conversation.id &&
      plan.status === "scheduled" &&
      Boolean(plan.attendance?.user && !plan.attendance.user.left_at) &&
      Number.isFinite(new Date(plan.starts_at ?? "").getTime()) &&
      new Date(plan.starts_at ?? "").getTime() > Date.now()
    ).sort((left, right) =>
      new Date(left.starts_at ?? 0).getTime() - new Date(right.starts_at ?? 0).getTime()
    )[0] ?? null
    : null;
  const anchorParticipant = detail?.participants.find((participant) =>
    participant.character_instance_id === detail.conversation.character_instance_id
  ) ?? detail?.participants[0];
  const groupPlanLabel = groupCompanionLabel(detail?.participants ?? []);
  const groupFavorite = detail?.conversation.metadata?.favorite === true,
    contextParticipant = detail?.participants.find((participant) =>
      participant.character_instance_id === contextParticipantId
    ) ?? detail?.participants[0],
    messageTypography = chatMessageTypography(detail?.conversation,{desktop:width>=920}),
    bubbleColors = resolveChatBubbleColors(detail?.conversation),
    showConversationRail = width >= 1080,
    showRightRail = width >= 920;
  useEffect(() => {
    if (!detail?.participants.length) {
      setContextParticipantId(null);
      return;
    }
    if (!contextParticipantId || !detail.participants.some((participant) =>
      participant.character_instance_id === contextParticipantId
    )) {
      setContextParticipantId(detail.participants[0]!.character_instance_id);
    }
  }, [contextParticipantId, detail?.participants]);
  const scopedPlannerLocation = snapshot?.locations.find((location) =>
    location.slug === params.location &&
    (!detail?.conversation.group_world_id ||
      location.world_id === detail.conversation.group_world_id)
  );
  useEffect(() => {
    if (!detail || !anchorParticipant || params.plan !== "1") return;
    const launchKey = `${detail.conversation.id}:${params.location ?? "any"}:${params.activity ?? "any"}:${params.switchPlanId??"create"}`;
    if (planLaunchHandledRef.current === launchKey) return;
    planLaunchHandledRef.current = launchKey;
    setPendingGroupActionId(null);
    setSwitchPlanId(params.switchPlanId??null);
    setShowPlans(true);
  }, [anchorParticipant, detail, params.activity, params.location, params.plan, params.switchPlanId]);
  useEffect(() => {
    if (params.plan !== "1") planLaunchHandledRef.current = null;
  }, [params.plan]);
  const groupPlanReconciliationKey = groupPlans
    .filter((plan) =>
      ((plan.status === "scheduled" || plan.status === "active") &&
        Boolean(plan.ends_at) && Boolean(plan.attendance?.user)) ||
      (plan.status === "completed" &&
        (plan.participant_instance_ids?.length ?? 1) > 1 &&
        !((plan.metadata?.groupPlanExperience as Record<string, unknown> | undefined)?.finalizedAt))
    )
    .map((plan) => `${plan.id}:${plan.ends_at}:${plan.character_instance_id}`)
    .sort()
    .join("|");
  const groupPlanStartKey = groupPlans
    .filter((plan) =>
      Boolean(plan.attendance?.user && !plan.attendance.user.left_at) &&
      Boolean(plan.starts_at) &&
      (plan.status === "scheduled" ||
        (plan.status === "active" && !plan.attendance?.character))
    )
    .map((plan) => `${plan.id}:${plan.status}:${plan.starts_at}:${Boolean(plan.attendance?.character)}`)
    .sort()
    .join("|");
  useEffect(() => {
    if (!params.id || !groupPlanStartKey) return;
    const candidates = groupPlans.filter((plan) =>
      Boolean(plan.attendance?.user && !plan.attendance.user.left_at) &&
      Boolean(plan.starts_at) &&
      (plan.status === "scheduled" ||
        (plan.status === "active" && !plan.attendance?.character))
    );
    const nextStart = Math.min(...candidates.map((plan) =>
      new Date(plan.starts_at!).getTime()
    ));
    if (!Number.isFinite(nextStart)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const activate = async () => {
      const due = candidates.filter((plan) =>
        new Date(plan.starts_at!).getTime() <= Date.now()
      );
      if (!due.length) return;
      try {
        await Promise.all(due.map((plan) =>
          joinCommitment(
            plan.id,
            plan.character_instance_id,
            `group-start:${plan.id}`,
          )
        ));
        if (cancelled) return;
        if (!cancelled) await refreshGroupDelta();
      } catch {
        if (!cancelled) timer = setTimeout(() => void activate(), 5_000);
      }
    };
    const delay = Math.max(0, nextStart - Date.now()) + 250;
    timer = setTimeout(() => void activate(), delay);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [groupPlanStartKey, params.id,refreshGroupDelta]);
  useEffect(() => {
    if (!params.id || !groupPlanReconciliationKey) return;
    const candidates = groupPlans.filter((plan) =>
      (((plan.status === "scheduled" || plan.status === "active") &&
        Boolean(plan.ends_at) && Boolean(plan.attendance?.user)) ||
        (plan.status === "completed" &&
          (plan.participant_instance_ids?.length ?? 1) > 1 &&
          !((plan.metadata?.groupPlanExperience as Record<string, unknown> | undefined)?.finalizedAt))) &&
      Boolean(plan.ends_at)
    );
    const nextEnd = Math.min(...candidates.map((plan) => new Date(plan.ends_at!).getTime()));
    if (!Number.isFinite(nextEnd)) return;
    let cancelled = false;
    const reconcile = async () => {
      const elapsed = candidates.filter((plan) =>
        new Date(plan.ends_at!).getTime() <= Date.now()
      );
      if (!elapsed.length) return;
      try {
        await Promise.all(elapsed.map((plan) =>
          getPlanExperience(plan.id, plan.character_instance_id)
        ));
        if (cancelled) return;
        if (!cancelled) await refreshGroupDelta();
      } catch {
        // Realtime or the next focus refresh will retry. The server operation is
        // idempotent, so a transient network failure cannot duplicate history.
      }
    };
    const delay = Math.max(0, nextEnd - Date.now()) + 750;
    const timer = setTimeout(() => void reconcile(), delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [groupPlanReconciliationKey, params.id,refreshGroupDelta]);
  const groupTimeline = useMemo(() => {
    if (!detail) return [] as GroupTimelineItem[];
    const events = collapsePlanTimelineEvents((detail.conversationEvents ?? []).filter((event) => event.entity_type === "shared_plan" && shouldShowPlanTimelineEvent(event)));
    return [
      ...detail.messages.filter(isVisibleChatMessage).map((value) => ({ kind: "message" as const, value })),
      ...(activeGroupPlan ? [] : (detail.conversationActions ?? []).filter((value) => value.status === "pending").map((value) => ({ kind: "action" as const, value }))),
      ...events.map((value) => ({ kind: "event" as const, value })),
    ].sort((left, right) => {
      const delta = new Date(left.value.created_at).getTime() - new Date(right.value.created_at).getTime();
      if (delta) return delta;
      return left.kind === "event" ? 1 : -1;
    });
  }, [activeGroupPlan, detail]);
  const unreadMessageId=detail?firstUnreadMessageId(detail.messages,unreadWindow.current):null;
  const appendMessage = (message: Message) =>
    setDetail((current) =>
      current
        ? {
          ...current,
          messages: reconcileMessages(current.messages,[message]),
          conversation: {
            ...current.conversation,
            last_message_at: message.created_at,
            last_message_preview: message.content,
            last_message_role: message.role,
          },
        }
        : current
    );
  useEffect(()=>{
    setReplyDrafts(emptyReplyDrafts());
    completedPrimaryRequests.current.clear();
    return()=>{if(abortRef.current!==backgroundDialogueController.current)abortRef.current?.abort();};
  },[params.id]);
  const handleEvent = (event: GroupDialogueEvent) => {
    if(event.type==='turn_started'||event.type==='message_delta'||event.type==='message_completed'||event.type==='turn_yielded'||event.type==='turn_cancelled'||event.type==='turn_completed')setReplyDrafts(current=>reduceReplyDrafts(current,event));
    if(event.type==='primary_completed'){
      appendMessage(event.message);
      completedPrimaryRequests.current.add(event.clientRequestId);
      finishPendingDialogue(event.message.conversation_id,event.clientRequestId);
      setSending(false);
      if(pendingImage){cleanupNormalizedImage(pendingImage.uri);setPendingImage(null);setPhotoUploadPhase('idle');pendingPhotoMessageRequestRef.current=null;pendingPhotoOptimisticMessageIdRef.current=null;}
    }
    if (event.type === "turn_started" && event.sourceMessage) {
      appendMessage(event.sourceMessage);
    }
    if (event.type === "speaker_typing") {
      setTyping((current) =>
        current.some((item) => item.id === event.characterInstanceId)
          ? current
          : [...current, {
            id: event.characterInstanceId,
            name: event.speakerName,
          }]
      );
    }
    if (event.type === "message_completed") {
      appendMessage(event.message);
      setTyping((current) =>
        current.filter((item) =>
          item.id !== event.message.speaker_character_instance_id
        )
      );
    }
    if (event.type === "media_offer_created") {
      setDetail((current) =>
        current &&
          !current.mediaOffers.some((offer) => offer.id === event.offer.id)
          ? { ...current, mediaOffers: [...current.mediaOffers, event.offer] }
          : current
      );
    }
    if (event.type === "reaction_added") {
      setDetail((current) =>
        current &&
          !current.reactions.some((reaction) =>
            reaction.id === event.reaction.id
          )
          ? { ...current, reactions: [...current.reactions, event.reaction] }
          : current
      );
    }
    if (event.type === "turn_yielded" || event.type === "turn_cancelled") {
      setTyping([]);
    }
  };
  const send = async (text = input, letThemTalk = false,retryRequestId?:string,retryMessageId?:string,retryMessage?:Message,photoDecline?:{anchorMessageId:string;speakerId?:string},onStarted?:()=>void) => {
    const message = text.trim();
    if (!detail || !message || replyPending) return;
    if (message.length > MESSAGE_CHARACTER_LIMIT) {
      setError(messageCharacterLimitError());
      return;
    }
    if(!retryMessageId&&!photoDecline&&dailyMessageExhausted){setError("You’ve used today’s free messages.");return;}
    if(connectionPhase!=='online')setShowSendConnectionNotice(true);
    if(!online){setError("You’re offline. Your draft is saved and ready when you reconnect.");return;}
    const derivedMentions = detail.participants.filter((participant) =>
      new RegExp(
        `(?:^|\\s)@?${
          escapeRegExp(
            participant.together_character_instances
              .together_character_templates.name.split(" ")[0] ?? "",
          )
        }(?:$|[\\s,.!?])`,
        "iu",
      ).test(message)
    ).map((participant) => participant.character_instance_id);
    const retryMetadata=retryMessage?.provider_metadata;
    const originalMentions=Array.isArray(retryMetadata?.mentions)
      ? retryMetadata.mentions.filter((id):id is string=>typeof id==='string'&&participantIds.includes(id))
      : null;
    const mentions=originalMentions??derivedMentions;
    const originalManualSpeaker=typeof retryMetadata?.manualSpeakerInstanceId==='string'&&participantIds.includes(retryMetadata.manualSpeakerInstanceId)
      ? retryMetadata.manualSpeakerInstanceId : null;
    const recipientRequest = photoDecline&&photoDecline.speakerId&&participantIds.includes(photoDecline.speakerId)
      ? {manualSpeakerInstanceId:photoDecline.speakerId}
      : retryMessage
      ? originalManualSpeaker ? {manualSpeakerInstanceId:originalManualSpeaker} : retryMetadata?.broadGroupRequest===true ? {broadGroupRequest:true} : {}
      : letThemTalk
      ? { broadGroupRequest: true }
      : groupRecipientRequest(recipientSelection, participantIds);
    const replyToMessageId=photoDecline?undefined:retryMessage
      ? typeof retryMetadata?.replyToMessageId==='string'?retryMetadata.replyToMessageId:undefined
      : replyTo?.id;
    const attempt=await authorizeReply(chatScope,()=>photoDecline
      ? Promise.resolve({contextPreference:'included' as const})
      : contextPricing.authorize({conversationId:detail.conversation.id,message,mentionedCharacterInstanceIds:mentions,replyToMessageId,...recipientRequest,letThemTalk}));
    if(!attempt)return;
    const {authorization:contextAuthorization,request}=attempt;
    const isCurrent=chatScope.capture();
    const previousSend=lastSendRef.current;
    const submissionKey=photoDecline?`${message}\u0000${photoDecline.anchorMessageId}`:message;
    if(previousSend?.text===submissionKey&&Date.now()-previousSend.startedAt<750){request.release();return;}
    lastSendRef.current={text:submissionKey,startedAt:Date.now()};
    abortRef.current?.abort();
    setReplyDrafts(emptyReplyDrafts());
    keepPinnedToBottom.current = true;
    forcePinnedUntil.current = Date.now() + 800;
    const controller = new AbortController();
    abortRef.current = controller;
    backgroundDialogueController.current=controller;
    const groupCacheGeneration=groupDetailCacheGeneration();
    if (!letThemTalk && !retryMessageId&&!photoDecline) setInput("");
    setSending(true);
    onStarted?.();
    setError("");
    const clientRequestId=retryRequestId??createClientRequestId();
    const optimistic:Message={id:retryMessageId??`local-${Date.now()}`,conversation_id:detail.conversation.id,role:"user",content:photoDecline?'[Photo declined]':message,client_request_id:clientRequestId,delivery_status:"pending",created_at:retryMessage?.created_at??new Date().toISOString(),provider_metadata:retryMessage?.provider_metadata??(photoDecline?{uiHidden:true,messageAction:'respond_to_declined_photo',anchorMessageId:photoDecline.anchorMessageId}:letThemTalk?{uiHidden:true,messageAction:'let_them_talk'}:undefined),attachments:[]};
    let persistedReply=false;
    mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,optimistic,groupCacheGeneration);
    const anchorCharacterId=detail.conversation.character_instance_id??detail.participants[0]?.character_instance_id;
    if(anchorCharacterId)beginPendingDialogue({conversationId:detail.conversation.id,characterInstanceId:anchorCharacterId,clientRequestId,startedAt:new Date().toISOString(),showTyping:true});
    setDetail((current)=>current?{...current,messages:retryMessageId?current.messages.map((item)=>item.id===retryMessageId?optimistic:item):[...current.messages,optimistic]}:current);
    settleGroupAtBottom();
    if(!retryMessageId&&!photoDecline)setReplyTo(null);
    try {
      await sendGroupDialogue(
        {
          ...contextAuthorization,
          conversationId: detail.conversation.id,
          message,
          clientRequestId,
          mentionedCharacterInstanceIds: mentions,
          replyToMessageId,
          ...recipientRequest,
          letThemTalk,
          ...(photoDecline?{messageAction:'respond_to_declined_photo' as const,anchorMessageId:photoDecline.anchorMessageId}:{}),
        },
        (event)=>{
          if(photoDecline&&event.type==='primary_completed'){clearPhotoDecline(photoDeclineKey,clientRequestId);setDeclinedPhotoReply(null);}
          if(event.type==='primary_completed'||event.type==='message_completed'){
            persistedReply=true;
            mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,event.message,groupCacheGeneration);
          }
          if(event.type==='turn_started'&&event.sourceMessage)
            mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,event.sourceMessage,groupCacheGeneration);
          if(isCurrent()&&abortRef.current===controller&&!controller.signal.aborted){handleEvent(event);if(completedPrimaryRequests.current.has(clientRequestId))request.release();}
        },
        controller.signal,
      );
      if(photoDecline){clearPhotoDecline(photoDeclineKey,clientRequestId);setDeclinedPhotoReply(null);}
      if(!isCurrent()||abortRef.current!==controller)return;
      if(!retryMessageId&&!photoDecline)consumeDailyMessageAllowance();
      if(!letThemTalk&&!retryMessageId&&!photoDecline&&!currentComposer.current.trim())await clearStoredDraft();
    } catch (caught) {
      if(photoDecline&&caught instanceof ApiError&&caught.code==='CONFLICT'){clearPhotoDecline(photoDeclineKey,clientRequestId);setDeclinedPhotoReply(null);}
      if(!persistedReply)mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,{...optimistic,delivery_status:'failed'},groupCacheGeneration);
      if (isCurrent()&&!controller.signal.aborted&&!completedPrimaryRequests.current.has(clientRequestId)) {
        const recovered=dialogueFailureMayHavePersisted(caught)?await recoverInterruptedGroupDialogue(clientRequestId,optimistic.id):false;
        if(!isCurrent())return;
        if(recovered){if(photoDecline){clearPhotoDecline(photoDeclineKey,clientRequestId);setDeclinedPhotoReply(null);}if(!retryMessageId&&!photoDecline)consumeDailyMessageAllowance();if(!letThemTalk&&!retryMessageId&&!photoDecline)await clearStoredDraft();return;}
        if(caught instanceof ApiError&&caught.code==="PLAN_LIMIT_REACHED")exhaustDailyMessageAllowance();
        setError(
          caught instanceof Error
            ? caught.message
            : "The group could not reply.",
        );
        if(!letThemTalk&&!retryMessageId&&!photoDecline)setInput(message);
        setDetail((current)=>current?{...current,messages:current.messages.map((item)=>item.id===optimistic.id?{...item,delivery_status:"failed"}:item)}:current);
      }
    } finally {
      request.release();
      finishPendingDialogue(detail.conversation.id,clientRequestId);
      if(backgroundDialogueController.current===controller)backgroundDialogueController.current=null;
      if (isCurrent()&&abortRef.current === controller) {
        abortRef.current = null;
        setTyping([]);
        setReplyDrafts(emptyReplyDrafts());
        setSending(false);
      }
    }
  };
  useEffect(()=>{
    const pending=readPhotoDecline(photoDeclineKey);
    if(!pending)return;
    let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined;
    const resume=async()=>{
      const current=readPhotoDecline(photoDeclineKey);
      if(!current||cancelled)return;
      if(current.startedAt&&Date.now()-current.startedAt<20_000){
        timer=setTimeout(()=>void resume(),20_000-(Date.now()-current.startedAt));
        return;
      }
      try{
        const dismissed=current.dismissed??(await manageMedia<{offer:MediaOffer}>({action:'dismiss_offer',offerId:current.offer.id})).offer;
        settlePhotoDecline(photoDeclineKey,dismissed);
        if(!cancelled&&dismissed.status==='declined')setDeclinedPhotoReply({offer:current.offer,dismissed,queuedAt:Date.now()});
      }catch(caught){
        if(cancelled)return;
        clearPhotoDecline(photoDeclineKey,current.offer.id);
        setError(caught instanceof Error?caught.message:'The declined photo could not continue.');
      }
    };
    void resume();
    return()=>{cancelled=true;if(timer)clearTimeout(timer);};
  },[chatScope,photoDeclineKey,setDeclinedPhotoReply]);
  useEffect(()=>{
    if(!declinedPhotoReply)return;
    const {offer,dismissed,queuedAt}=declinedPhotoReply;
    const anchor=declinedPhotoReplyAnchor(offer,dismissed,detail?.messages??[]);
    if(!anchor){setDeclinedPhotoReply(null);return;}
    if(!online)return;
    if(Date.now()-queuedAt>60_000){setDeclinedPhotoReply(null);setError('The photo was declined, but the chat reply could not start. Send a message to continue.');return;}
    const timer=setTimeout(()=>setDeclinedPhotoReply((current)=>current?.offer.id===offer.id?{...current}:current),1_500);
    if(replyPending)return()=>clearTimeout(timer);
    const startedAt=readPhotoDecline(photoDeclineKey)?.startedAt;
    if(startedAt&&Date.now()-startedAt<20_000)return()=>clearTimeout(timer);
    const originalMessage=detail?.messages.find((message)=>message.role==='user'&&
      message.client_request_id===offer.preview_metadata?.clientRequestId&&message.provider_metadata?.uiHidden!==true);
    const requestText=originalMessage?.content?.trim()||'Continue after the declined photo request.';
    const speakerId=typeof offer.preview_metadata?.senderCharacterInstanceId==='string'
      ? offer.preview_metadata.senderCharacterInstanceId : undefined;
    void send(requestText,false,offer.id,undefined,undefined,{anchorMessageId:anchor,speakerId},()=>{
      startPhotoDeclineReply(photoDeclineKey,offer.id);
    });
    return()=>clearTimeout(timer);
  },[declinedPhotoReply,detail?.messages,replyPending,online,photoDeclineKey,setDeclinedPhotoReply]);
  replayPersistedGroupDialogueRef.current=(message)=>{
    if(!message.client_request_id)return;
    const photoDecline=message.provider_metadata?.messageAction==='respond_to_declined_photo'&&typeof message.provider_metadata.anchorMessageId==='string'
      ? {anchorMessageId:message.provider_metadata.anchorMessageId,speakerId:typeof message.provider_metadata.manualSpeakerInstanceId==='string'?message.provider_metadata.manualSpeakerInstanceId:undefined}
      : undefined;
    void send(declinedPhotoReplayText(message,detail?.messages??[]),false,message.client_request_id,message.id,message,photoDecline);
  };
  const sendPrepared = async () => {
    const message = input.trim(), selectedImage = pendingImage;
    if (!detail || (!message && !selectedImage) || replyPending) return;
    if (message.length > MESSAGE_CHARACTER_LIMIT) {
      setError(messageCharacterLimitError());
      return;
    }
    if(dailyMessageExhausted){setError("You’ve used today’s free messages.");return;}
    if(connectionPhase!=='online')setShowSendConnectionNotice(true);
    if(!online){setError("You’re offline. Your draft is saved and ready when you reconnect.");return;}
    const attempt=await authorizeReply(chatScope,()=>contextPricing.authorize({conversationId:detail.conversation.id,message,mentionedCharacterInstanceIds:mentionedParticipants(message,detail.participants),replyToMessageId:replyTo?.id,...groupRecipientRequest(recipientSelection,participantIds)}));
    if(!attempt)return;
    const {authorization:contextAuthorization,request}=attempt;
    const isCurrent=chatScope.capture();
    const groupCacheGeneration=groupDetailCacheGeneration();
    const submissionKey=`${message}\u0000${selectedImage?.uri??""}`;
    const previousSend=lastSendRef.current;
    if(previousSend?.text===submissionKey&&Date.now()-previousSend.startedAt<750){request.release();return;}
    lastSendRef.current={text:submissionKey,startedAt:Date.now()};
    abortRef.current?.abort();
    setReplyDrafts(emptyReplyDrafts());
    keepPinnedToBottom.current = true;
    forcePinnedUntil.current = Date.now() + 800;
    const controller = new AbortController();
    abortRef.current = controller;
    backgroundDialogueController.current=controller;
    setInput("");
    setSending(true);
    setError("");
    const mentions = mentionedParticipants(message, detail.participants),
      reply = replyTo;
    const recipientRequest = groupRecipientRequest(
      recipientSelection,
      participantIds,
    );
    const clientRequestId=selectedImage?(pendingPhotoMessageRequestRef.current??createClientRequestId()):createClientRequestId();
    const optimisticId=selectedImage?(pendingPhotoOptimisticMessageIdRef.current??`local-${Date.now()}`):`local-${Date.now()}`;
    if(selectedImage){pendingPhotoMessageRequestRef.current=clientRequestId;pendingPhotoOptimisticMessageIdRef.current=optimisticId;}
    const optimistic:Message={id:optimisticId,conversation_id:detail.conversation.id,role:"user",content:message||"[Photo]",client_request_id:clientRequestId,delivery_status:"pending",created_at:new Date().toISOString(),attachments:[],provider_metadata:selectedImage?{optimisticPhoto:true}:undefined};
    mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,optimistic,groupCacheGeneration);
    const anchorCharacterId=detail.conversation.character_instance_id??detail.participants[0]?.character_instance_id;
    if(anchorCharacterId)beginPendingDialogue({conversationId:detail.conversation.id,characterInstanceId:anchorCharacterId,clientRequestId,startedAt:new Date().toISOString(),showTyping:true});
    setDetail((current)=>current?{...current,messages:current.messages.some((item)=>item.id===optimisticId)?current.messages.map((item)=>item.id===optimisticId?optimistic:item):[...current.messages,optimistic]}:current);
    settleGroupAtBottom();
    setReplyTo(null);
    let attachmentId: string | undefined;
    try {
      if(selectedImage){
        const anchor=detail.conversation.character_instance_id??detail.participants[0]?.character_instance_id;
        if(!anchor)throw new Error('This group has no available companion.');
        const attachment=await uploadConversationImage({image:selectedImage,conversationId:detail.conversation.id,characterInstanceId:anchor,text:message,isCurrent:()=>groupDetailCacheGeneration()===groupCacheGeneration&&!controller.signal.aborted,onPhase:(phase)=>{if(isCurrent())setPhotoUploadPhase(phase);},onPrepared:(id)=>{attachmentId=id;}});
        if(!attachment){mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,{...optimistic,delivery_status:'failed'},groupCacheGeneration);return;}
        attachmentId=attachment.id;
      }
      await sendGroupDialogue(
        {
          ...contextAuthorization,
          conversationId: detail.conversation.id,
          message,
          attachmentIds: attachmentId ? [attachmentId] : [],
          clientRequestId,
          mentionedCharacterInstanceIds: mentions,
          replyToMessageId: reply?.id,
          ...recipientRequest,
        },
        (event)=>{
          if(event.type==='primary_completed'||event.type==='message_completed')
            mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,event.message,groupCacheGeneration);
          if(event.type==='turn_started'&&event.sourceMessage)
            mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,event.sourceMessage,groupCacheGeneration);
          if(isCurrent()&&abortRef.current===controller&&!controller.signal.aborted){handleEvent(event);if(completedPrimaryRequests.current.has(clientRequestId))request.release();}
        },
        controller.signal,
      );
      if(!isCurrent()||abortRef.current!==controller){if(selectedImage)cleanupNormalizedImage(selectedImage.uri);return;}
      consumeDailyMessageAllowance();
      if (selectedImage&&!completedPrimaryRequests.current.has(clientRequestId)) {
        cleanupNormalizedImage(selectedImage.uri);
        setPendingImage(null);
        setPhotoUploadPhase("idle");
        pendingPhotoMessageRequestRef.current=null;
        pendingPhotoOptimisticMessageIdRef.current=null;
      }
      if(!currentComposer.current.trim())await clearStoredDraft();
    } catch (caught) {
      const recovered=dialogueFailureMayHavePersisted(caught)&&!controller.signal.aborted&&(!selectedImage||Boolean(attachmentId))
        ? await recoverPersistedReply({requestId:clientRequestId,
            isCurrent:()=>groupDetailCacheGeneration()===groupCacheGeneration&&!controller.signal.aborted,
            load:()=>loadGroupDetail(detail.conversation.id,{messageLimit:30,timeoutMs:20_000}),
            messages:(page)=>page.messages})
        : null;
      if(recovered?.latest)cacheCompleteGroupDetail(groupCacheScope,recovered.latest);
      const persistedUser=(recovered?.latest?.messages??readCachedGroupDetail(groupCacheScope,detail.conversation.id)?.detail.messages??[])
        .some((item)=>item.role==='user'&&item.client_request_id===clientRequestId&&!item.id.startsWith('local-'));
      if(!controller.signal.aborted&&!persistedUser)
        mergeGroupStreamMessage(groupCacheScope,detail.conversation.id,{...optimistic,delivery_status:'failed'},groupCacheGeneration);
      if (isCurrent()&&!controller.signal.aborted&&!completedPrimaryRequests.current.has(clientRequestId)) {
        if(recovered?.latest)setDetail((current)=>mergeGroupDetailRefresh(current,recovered.latest!,[optimistic.id]));
        if(recovered?.status==='recovered'){
          consumeDailyMessageAllowance();
          if(selectedImage){cleanupNormalizedImage(selectedImage.uri);setPendingImage(null);setPhotoUploadPhase("idle");pendingPhotoMessageRequestRef.current=null;pendingPhotoOptimisticMessageIdRef.current=null;}
          await clearStoredDraft();
          return;
        }
        if(persistedUser){setError('Message sent. The group reply is taking longer; it will appear here when ready.');return;}
        if(attachmentId)void removePendingAttachment(attachmentId).catch(()=>undefined);
        if(selectedImage)setPhotoUploadPhase("failed");
        if(caught instanceof ApiError&&caught.code==="PLAN_LIMIT_REACHED"){exhaustDailyMessageAllowance();if(selectedImage)setShowPhotoPaywall(true);}
        setError(
          caught instanceof Error
            ? caught.message
            : "The group could not reply.",
        );
        setInput(message);
        setDetail((current)=>current?{...current,messages:current.messages.map((item)=>item.id===optimistic.id?{...item,delivery_status:"failed"}:item)}:current);
      }
    } finally {
      request.release();
      finishPendingDialogue(detail.conversation.id,clientRequestId);
      if(backgroundDialogueController.current===controller)backgroundDialogueController.current=null;
      if (isCurrent()&&abortRef.current === controller) {
        abortRef.current = null;
        setTyping([]);
        setReplyDrafts(emptyReplyDrafts());
        setSending(false);
      }
    }
  };
  const stopGroupTurn = async () => {
    if (!detail || stoppingTurn) return;
    setStoppingTurn(true);
    abortRef.current?.abort();
    setTyping([]);
    try {
      await manageGroup<{ cancelled: boolean }>({
        action: "cancel_turn",
        conversationId: detail.conversation.id,
      });
      await refreshGroupDelta();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The group reply could not be stopped.",
      );
    } finally {
      if(pendingDialogue)finishPendingDialogue(detail.conversation.id,pendingDialogue.clientRequestId);
      setSending(false);
      setStoppingTurn(false);
    }
  };
  const choosePhoto = async (source:"camera"|"library"="library") => {
    if(!photoSharingEntitled){setShowPhotoMenu(false);setShowPhotoPaywall(true);return;}
    try {
      if(Platform.OS!=="web"){
        const permission=source==="camera"?await ImagePicker.requestCameraPermissionsAsync():await ImagePicker.requestMediaLibraryPermissionsAsync();
        if(!permission.granted){setError(source==="camera"?"Camera access is needed to take a photo.":"Photo access is needed to choose a photo.");return;}
      }
      const options=userImagePickerOptions(source),result = source==="camera"?await ImagePicker.launchCameraAsync(options):await ImagePicker.launchImageLibraryAsync(options);
      setShowPhotoMenu(false);
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0],
        normalized = await normalizeUserImage({
          uri: asset.uri,
          width: asset.width,
          height: asset.height,
          fileSize: asset.fileSize,
          fileName: asset.fileName,
        }, .88);
      cleanupNormalizedImage(pendingImage?.uri);
      const previousOptimisticId=pendingPhotoOptimisticMessageIdRef.current;
      if(previousOptimisticId)setDetail((current)=>current?{...current,messages:current.messages.filter((item)=>item.id!==previousOptimisticId)}:current);
      setPendingImage({...normalized,requestId:createClientRequestId()});
      pendingPhotoMessageRequestRef.current=null;
      pendingPhotoOptimisticMessageIdRef.current=null;
      setPhotoUploadPhase("idle");
      setError("");
    } catch (caught) {
      setShowPhotoMenu(false);
      setError(
        caught instanceof Error
          ? caught.message
          : "That photo could not be opened.",
      );
    }
  };
  const requestSharePhoto=(source:"camera"|"library")=>handlePhotoSharingTap(photoSharingEntitled,{openPicker:()=>void choosePhoto(source),openPaywall:()=>{setShowPhotoMenu(false);setShowPhotoPaywall(true);}});
  const openPhotoMenu = () => {
    if (Platform.OS === 'ios') return;
    if (!detail) return;
    const preferred = manualSpeaker &&
        detail.participants.some((item) =>
          item.character_instance_id === manualSpeaker
        )
      ? manualSpeaker
      : detail.participants[0]?.character_instance_id;
    setPhotoSubjects(preferred ? [preferred] : []);
    setPhotoSpicyUnlocked(false);
    setPhotoMenuError("");
    setShowPhotoMenu(true);
  };
  const togglePhotoSubject = (characterInstanceId: string) => {
    setPhotoSubjects((current) =>
      current.includes(characterInstanceId)
        ? current.filter((id) => id !== characterInstanceId)
        : current.length < 2
        ? [...current, characterInstanceId]
        : [current[1]!, characterInstanceId]
    );
  };
  const requestGroupPhoto = async (description?: string) => {
    if (!detail || !photoSubjects.length || photoRequestBusy || replyPending) return;
    if(dailyMessageExhausted){setShowPhotoMenu(false);setError("You’ve used today’s free messages.");return;}
    const request=chatScope.start('reply');if(!request)return;
    const isCurrent=chatScope.capture();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhotoRequestBusy(true);
    setError("");
    const selected = photoSubjects.map((id) =>
      detail.participants.find((item) => item.character_instance_id === id)
    ).filter(Boolean) as GroupParticipant[];
    const names = selected.map((participant) =>
      participant.together_character_instances.together_character_templates.name
        .split(" ")[0] ?? ""
    );
    const message = groupPhotoRequestText(names, photoSpicyUnlocked, description);
    if (!message) { request.release();setPhotoRequestBusy(false);abortRef.current=null;return; }
    setShowPhotoMenu(false);
    const clientRequestId=createClientRequestId();
    const anchorCharacterId=photoSubjects[0]??detail.conversation.character_instance_id??detail.participants[0]?.character_instance_id;
    if(anchorCharacterId)beginPendingDialogue({conversationId:detail.conversation.id,characterInstanceId:anchorCharacterId,clientRequestId,startedAt:new Date().toISOString(),showTyping:true});
    settleGroupAtBottom();
    try {
      await sendGroupDialogue(
        {
          contextPreference:'included',
          conversationId: detail.conversation.id,
          message,
          clientRequestId,
          mentionedCharacterInstanceIds: photoSubjects,
          photoSubjectCharacterInstanceIds: photoSubjects,
          manualSpeakerInstanceId: photoSubjects[0],
        },
        (event)=>{if(isCurrent()&&abortRef.current===controller&&!controller.signal.aborted)handleEvent(event);},
        controller.signal,
      );
      if(!isCurrent())return;
      consumeDailyMessageAllowance();
      setPhotoDescription("");
    } catch (caught) {
      if (isCurrent()&&!controller.signal.aborted) {
        const recovered=dialogueFailureMayHavePersisted(caught)?await recoverInterruptedGroupDialogue(clientRequestId,''):false;
        if(!isCurrent())return;
        if(recovered){consumeDailyMessageAllowance();return;}
        if(caught instanceof ApiError&&caught.code==="PLAN_LIMIT_REACHED")exhaustDailyMessageAllowance();
        setError(
          caught instanceof Error
            ? caught.message
            : "The photo request could not be prepared.",
        );
      }
    } finally {
      request.release();
      finishPendingDialogue(detail.conversation.id,clientRequestId);
      if(isCurrent())setPhotoRequestBusy(false);
      if (isCurrent()&&abortRef.current === controller) {
        abortRef.current = null;
        setTyping([]);
      }
    }
  };
  const acceptMediaOffer = async (offer: MediaOffer,paymentMethod:"credits"|"daily_included"="credits") => {
    const request=chatScope.start('photo-offer-action');
    if(!request)return;
    setMediaOfferBusy(offer.id);
    setDetail(current => current ? {...current, mediaOffers: (current.mediaOffers ?? []).map(item => item.id === offer.id ? queueServerPhotoOfferAcceptance(item) : item)} : current);
    try {
      const result = await manageMedia<
        {
          state: "accepted" | "needs_credits" | "daily_unavailable" | "expired";
          offer: MediaOffer;
          media?: GeneratedMedia;
          creditBalance: number;
          required?: number;
          dailyPhotoAllowanceRemaining?: number;
        }
      >({
        action: "accept_offer",
        offerId: offer.id,
        requestId: createClientRequestId(),
        paymentMethod,
      });
      if(!request.isCurrent())return;
      setDetail(current => current ? {...current, mediaOffers:(current.mediaOffers ?? []).map(item => item.id === offer.id ? result.offer : item)} : current);
      if(result.state==="daily_unavailable"){
        setDetail((current)=>current?{...current,mediaOffers:(current.mediaOffers??[]).map((item)=>item.source==="user_request"&&item.status==="pending"?{...item,preview_metadata:{...item.preview_metadata,dailyPhotoAllowanceRemaining:0}}:item)}:current);
        Alert.alert("Included photos used","You have used today’s included photos. You can still create this one with Credits.");
        return;
      }
      if (result.state === "needs_credits") {
        setError(
          `This photo needs ${
            result.required ?? offer.credit_cost
          } Kivelle Credits. You have ${result.creditBalance}.`,
        );
        return;
      }
      if(result.state==="expired"){
        setDetail((current)=>current?{...current,mediaOffers:(current.mediaOffers??[]).filter((item)=>item.id!==offer.id)}:current);
        setError("That photo moment has passed.");
        return;
      }
      const dailyRemaining=Math.max(0,Number(result.dailyPhotoAllowanceRemaining??result.offer.preview_metadata?.dailyPhotoAllowanceRemaining??0));
      setDetail((current) =>
        current
          ? {
            ...current,
            mediaOffers: (current.mediaOffers ?? []).map((item) =>
              item.id === offer.id ? {...result.offer,preview_metadata:{...result.offer.preview_metadata,dailyPhotoAllowanceRemaining:dailyRemaining}} : paymentMethod==="daily_included"&&item.source==="user_request"&&item.status==="pending"?{...item,preview_metadata:{...item.preview_metadata,dailyPhotoAllowanceRemaining:dailyRemaining}}:item
            ),
            generatedMedia: result.media
              ? [
                ...(current.generatedMedia ?? []).filter((item) =>
                  item.id !== result.media!.id
                ),
                result.media,
              ]
              : current.generatedMedia,
          }
          : current
      );
    } catch (caught) {
      if(!request.isCurrent())return;
      const recovered = await waitForPhotoOfferStatus({loadStatus: () => loadPhotoOfferStatus(offer.id)});
      if(!request.isCurrent())return;
      setDetail(current => current ? {
        ...mergeGroupMedia(current, recovered?.media ? [recovered.media] : []),
        mediaOffers: (current.mediaOffers ?? []).map(item => item.id === offer.id ? recovered?.offer ?? offer : item),
      } : current);
      if (recovered?.offer.status === 'accepted' && recovered.media) { setError(''); return; }
      setError(
        caught instanceof Error
          ? caught.message
          : "The photo could not be prepared.",
      );
    } finally {
      if(request.isCurrent())setMediaOfferBusy(null);
      request.release();
    }
  };
  const declineMediaOffer = async (offer: MediaOffer) => {
    const request=chatScope.start('photo-offer-action');
    if(!request)return;
    rememberPhotoDecline(photoDeclineKey,offer);
    hideCachedGroupPhotoOffer(groupCacheScope,offer.conversation_id??params.id??'',offer.id);
    setDetail((current)=>current&&current.conversation.id===params.id
      ? {...current,mediaOffers:(current.mediaOffers??[]).filter((item)=>item.id!==offer.id)}
      : current);
    setMediaOfferBusy(offer.id);
    try {
      const result=await manageMedia<{offer:MediaOffer;removedMediaId:string|null}>({ action: "dismiss_offer", offerId: offer.id });
      settlePhotoDecline(photoDeclineKey,result.offer);
      if(result.removedMediaId)hideCachedGroupPhotoOffer(groupCacheScope,offer.conversation_id??params.id??'',offer.id,result.removedMediaId);
      if(!request.isCurrent())return;
      setDetail((current) =>
        current
          ? {
            ...current,
            mediaOffers: (current.mediaOffers ?? []).filter((item) =>
              item.id !== offer.id
            ),
            generatedMedia: result.removedMediaId
              ? (current.generatedMedia ?? []).filter((item) => item.id !== result.removedMediaId)
              : current.generatedMedia,
          }
          : current
      );
      if(result.offer.status==='declined'&&offer.source==='user_request')
        setDeclinedPhotoReply({offer,dismissed:result.offer,queuedAt:Date.now()});
    } catch (caught) {
      clearPhotoDecline(photoDeclineKey,offer.id);
      restoreCachedGroupPhotoOffer(groupCacheScope,offer.conversation_id??params.id??'',offer);
      if(!request.isCurrent())return;
      setDetail((current)=>current&&current.conversation.id===params.id&&!(current.mediaOffers??[]).some((item)=>item.id===offer.id)
        ? {...current,mediaOffers:[...current.mediaOffers,offer]}
        : current);
      setError(
        caught instanceof Error
          ? caught.message
          : "The photo offer could not be dismissed.",
      );
    } finally {
      if(request.isCurrent())setMediaOfferBusy(null);
      request.release();
    }
  };
  const retryGeneratedMedia = async (media: GeneratedMedia) => {
    const request=chatScope.start('photo-offer-action');
    if(!request)return;
    setMediaOfferBusy(media.id);
    try {
      const result = await manageMedia<{ media: GeneratedMedia }>({
        action: "retry",
        mediaId: media.id,
      });
      if(!request.isCurrent())return;
      setDetail((current) =>
        current
          ? {
            ...current,
            generatedMedia: (current.generatedMedia ?? []).map((item) =>
              item.id === media.id ? result.media : item
            ),
            mediaOffers: (current.mediaOffers ?? []).map((item) =>
              item.generated_media_id === media.id
                ? { ...item, status: "accepted", failure_reason_safe: null }
                : item
            ),
          }
          : current
      );
    } catch (caught) {
      if(request.isCurrent())setError(
        caught instanceof Error
          ? caught.message
          : "The photo could not be retried.",
      );
    } finally {
      if(request.isCurrent())setMediaOfferBusy(null);
      request.release();
    }
  };
  const reloadGroup = async () => {
    if (!detail) return;
    await refreshGroupDelta();
  };
  const openGroupPlanner = (change = false) => {
    if (!detail || !anchorParticipant) return;
    setShowGroupMenu(false);
    setPendingGroupActionId(null);
    setSwitchPlanId(change ? activeGroupPlan?.id ?? null : null);
    setShowPlans(true);
  };
  const openGroupSuggestionPlanner = (action: ConversationAction) => {
    setPendingGroupActionId(action.id);
    setSwitchPlanId(null);
    setShowPlans(true);
  };
  const acceptGroupPlanSuggestion = async (
    action: ConversationAction,
    timingChoice: "now" | "in_one_hour",
  ) => {
    const request=chatScope.start('plan-mutation');
    if(!request)return;
    setPlanActionBusyId(action.id);
    setError("");
    try {
      await confirmConversationAction(action.id, { timingChoice });
      if(!request.isCurrent())return;
      setDetail((current)=>current?{...current,conversationActions:current.conversationActions.filter((item)=>item.id!==action.id)}:current);
      await reloadGroup();
    } catch (caught) {
      if(request.isCurrent())setError(caught instanceof Error ? caught.message : "The group plan could not be saved.");
    } finally {
      if(request.isCurrent())setPlanActionBusyId(null);
      request.release();
    }
  };
  const dismissGroupPlanSuggestion = async (action: ConversationAction) => {
    const request=chatScope.start('plan-mutation');
    if(!request)return;
    setDetail((current) => current ? {
      ...current,
      conversationActions: current.conversationActions.filter((item) => item.id !== action.id),
    } : current);
    try {
      await dismissConversationAction(action.id);
    } catch (caught) {
      if(request.isCurrent()){
        setError(caught instanceof Error ? caught.message : "That suggestion could not be dismissed.");
        await reloadGroup().catch(() => undefined);
      }
    }finally{request.release();}
  };
  const openActivityPicker=()=>{setShowGroupMenu(false);setShowActivities(true);};
  const savePlanActivity=async(activity:string)=>{
    if(!activeGroupPlan||!detail||replyPending)throw new Error('Wait for the current reply to finish.');
    const request=chatScope.start('plan-mutation');if(!request)throw new Error('Another plan change is still finishing.');
    if(activityRequestRef.current?.activity!==activity)activityRequestRef.current={activity,requestId:createClientRequestId()};
    try{const experience=await changePlanActivity(activeGroupPlan.id,detail.conversation.id,activity,activityRequestRef.current.requestId);if(!request.isCurrent())return;useTogether.getState().upsertPlan(experience.plan);if(experience.scene)useTogether.getState().upsertSceneSession(experience.scene);activityRequestRef.current=null;await reloadGroup();}
    finally{request.release();}
  };
  const saveGroupPlan = async (option: PlanOption, timing: PlanTimingSelection) => {
    if (!detail || !anchorParticipant) return;
    const request=chatScope.start('plan-mutation');
    if(!request)return;
    setBusy(true);
    setError("");
    try {
      if (switchPlanId) {
        if (timing.choice !== "now") throw new Error("Choose Switch Now to replace the active group plan.");
        const currentPlan = groupPlans.find((plan) => plan.id === switchPlanId);
        if (!currentPlan) throw new Error("That group plan is no longer active.");
        await switchPlanExperience({
          currentPlanId: switchPlanId,
          characterInstanceId: currentPlan.character_instance_id,
          activityKey: option.activityKey,
          locationId: option.locationId,
          sourceConversationId: detail.conversation.id,
          requestId: planRequestIdRef.current,
        });
      } else if (pendingGroupActionId) {
        await confirmConversationAction(pendingGroupActionId, {
          activityKey: option.activityKey,
          locationId: option.locationId,
          ...(timing.choice === "custom"
            ? { timingChoice: "custom" as const, startsAt: timing.startsAt }
            : { timingChoice: timing.choice }),
        });
      } else {
        await createSharedPlan({
          activityKey: option.activityKey,
          locationId: option.locationId,
          characterInstanceId: anchorParticipant.character_instance_id,
          ...(timing.choice === "custom"
            ? { timingChoice: "custom" as const, startsAt: timing.startsAt }
            : { timingChoice: timing.choice }),
          requestId: planRequestIdRef.current,
          source: "manual_planner",
          sourceConversationId: detail.conversation.id,
        });
      }
      if(!request.isCurrent())return;
      planRequestIdRef.current = createClientRequestId();
      setShowPlans(false);
      setSwitchPlanId(null);
      setPendingGroupActionId(null);
      router.setParams({ plan: undefined, location: undefined, activity: undefined, switchPlanId:undefined });
      await reloadGroup();
    } catch (caught) {
      if(request.isCurrent())setError(caught instanceof Error ? caught.message : "The group plan could not be saved.");
    } finally {
      if(request.isCurrent())setBusy(false);
      request.release();
    }
  };
  const startGroupPlan = async (plan: SharedPlan) => {
    if (!detail) return;
    const request=chatScope.start('plan-mutation');
    if(!request)return;
    setPlanActionBusyId(plan.id);
    setError("");
    try {
      await joinCommitment(plan.id, plan.character_instance_id);
      if(!request.isCurrent())return;
      await reloadGroup();
    } catch (caught) {
      if(request.isCurrent())setError(caught instanceof Error ? caught.message : "The group plan could not be started.");
    } finally {
      if(request.isCurrent())setPlanActionBusyId(null);
      request.release();
    }
  };
  const requestEndGroupPlan = (plan: SharedPlan) => confirmAction({
    title: "End this group plan?",
    message: `This closes the shared scene with ${groupPlanLabel} and saves what happened for everyone.`,
    confirmLabel: "End plan",
    onConfirm: async () => {
      const request=chatScope.start('plan-mutation');
      if(!request)return;
      setPlanActionBusyId(plan.id);
      setError("");
      try {
        await endPlanExperience(plan.id, plan.character_instance_id);
        if(!request.isCurrent())return;
        setShowGroupMenu(false);
        await reloadGroup();
      } catch (caught) {
        if(request.isCurrent())setError(caught instanceof Error ? caught.message : "The group plan could not be ended.");
      } finally {
        if(request.isCurrent())setPlanActionBusyId(null);
        request.release();
      }
    },
  });
  const cancelGroupPlan = (plan: SharedPlan) => confirmAction({
    title: "Cancel this group plan?",
    message: `Cancel ${plan.title} for the whole group?`,
    confirmLabel: "Cancel plan",
    onConfirm: async () => {
      const request=chatScope.start('plan-mutation');
      if(!request)return;
      setPlanActionBusyId(plan.id);
      try {
        await managePlan({ action: "cancel", planId: plan.id, conversationId: detail?.conversation.id });
        if(!request.isCurrent())return;
        await reloadGroup();
      } catch (caught) {
        if(request.isCurrent())setError(caught instanceof Error ? caught.message : "The group plan could not be cancelled.");
      } finally {
        if(request.isCurrent())setPlanActionBusyId(null);
        request.release();
      }
    },
  });
  const toggleGroupFavorite = async () => {
    if (!detail || favoriteBusy) return;
    const previous = detail,
      favorite = !groupFavorite;
    setFavoriteBusy(true);
    setDetail({
      ...detail,
      conversation: {
        ...detail.conversation,
        metadata: { ...(detail.conversation.metadata ?? {}), favorite },
      },
    });
    try {
      const next = await manageGroup<GroupDetail>({
        action: "set_favorite",
        conversationId: detail.conversation.id,
        favorite,
      });
      setDetail(next);
      upsertConversation(next.conversation);
    } catch (caught) {
      setDetail(previous);
      setError(
        caught instanceof Error
          ? caught.message
          : "That favorite could not be saved.",
      );
    } finally {
      setFavoriteBusy(false);
    }
  };
  const toggleGroupPinned=async()=>{
    if(!detail||pinBusy)return;
    setPinBusy(true);
    try{
      const conversation=await setConversationPinned(detail.conversation.id,!isConversationPinned(detail.conversation));
      setDetail((current)=>current?{...current,conversation}:current);
      upsertConversation(conversation);
    }catch(caught){
      setError(caught instanceof Error?caught.message:"That chat could not be pinned.");
    }finally{
      setPinBusy(false);
    }
  };
  const startFreshGroupChat = () => {
    if (!detail) return;
    confirmAction({
      title: "Start a fresh group chat?",
      message:
        "This creates a clean transcript with the same companions. Their relationships, memories, and any current group plan will continue.",
      confirmLabel: "Start fresh chat",
      onConfirm: async () => {
        setBusy(true);
        try {
          const next = await manageGroup<GroupDetail>({
            action: "fresh",
            conversationId: detail.conversation.id,
            requestId: freshRequestIdRef.current,
          });
          freshRequestIdRef.current = createClientRequestId();
          setShowGroupMenu(false);
          loadedGroupRef.current = next.conversation.id;
          setDetail(next);
          upsertConversation(next.conversation);
          await refresh();
          navigateGroupSurface(
            Platform.OS === "web"
              ? groupConversationWebHref(next.conversation.id)
              : `/group-chat?id=${next.conversation.id}`,
            "replace",
          );
        } catch (caught) {
          setError(
            caught instanceof Error
              ? caught.message
              : "A fresh group chat could not be started.",
          );
        } finally {
          setBusy(false);
        }
      },
    });
  };
  const toggleGroupMessageSaved=async(message:Message)=>{
    if(!detail||message.id.startsWith('local-'))return;
    const favorite=!isMessageFavorite(message),previous=message.user_metadata;
    setDetail((current)=>current?{...current,messages:current.messages.map((item)=>item.id===message.id?{...item,user_metadata:{...(item.user_metadata??{}),favorite}}:item)}:current);
    try{const updated=await setMessageFavorite(detail.conversation.id,message.id,favorite);setDetail((current)=>current?{...current,messages:current.messages.map((item)=>item.id===message.id?{...item,...updated}:item)}:current);}
    catch(caught){setDetail((current)=>current?{...current,messages:current.messages.map((item)=>item.id===message.id?{...item,user_metadata:previous}:item)}:current);setError(caught instanceof Error?caught.message:'That message could not be saved.');}
  };
  const changeQuickActions=(value:ChatQuickAction[])=>{
    quickActionPreference.change(value);
    if(!detail)return;
    setDetail((current)=>current?{...current,conversation:{...current.conversation,metadata:{...current.conversation.metadata,chatQuickActions:value,chatQuickActionsVersion:2}}}:current);
    const current=useTogether.getState().snapshot?.conversations.find((item)=>item.id===detail.conversation.id)??detail.conversation;
    upsertConversation({...current,metadata:{...current.metadata,chatQuickActions:value,chatQuickActionsVersion:2}});
  };
  const deleteSharedPhoto=(attachment:ConversationAttachment)=>confirmAction({title:"Delete this photo?",message:"The private file and its derived visual description will be removed immediately. This cannot be undone.",confirmLabel:"Delete photo",destructive:true,onConfirm:async()=>{try{await deleteConversationAttachment(attachment.id);setDetail((current)=>current?{...current,messages:current.messages.map((message)=>({...message,attachments:(message.attachments??message.together_conversation_attachments??[]).filter((item)=>item.id!==attachment.id),together_conversation_attachments:(message.together_conversation_attachments??[]).filter((item)=>item.id!==attachment.id)}))}:current);}catch(caught){setError(caught instanceof Error?caught.message:"The photo could not be deleted.");}}});
  const deleteGroupConversation = () => {
    if (!detail) return;
    confirmAction({
      title: "Delete this conversation?",
      message:
        "It will disappear from Messages, but its text can be restored from Settings → Archived Chats for 30 days. Uploaded photos are removed immediately and cannot be restored. Companion memories, relationships, and Moments remain.",
      confirmLabel: "Delete conversation",
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await manageConversation({
            action: "delete",
            conversationId: detail.conversation.id,
          });
          setShowGroupMenu(false);
          await refresh();
          if(Platform.OS==="web")navigateGroupSurface("/chat-tab?messages=1","replace");
          else if(router.canGoBack())router.back();
          else router.replace(MESSAGES_INBOX_ROUTE as never);
        } catch (caught) {
          setError(
            caught instanceof Error
              ? caught.message
              : "The conversation could not be deleted.",
          );
        } finally {
          setBusy(false);
        }
      },
    });
  };
  const selectMention = (participant: GroupParticipant) => {
    const first =
      participant.together_character_instances.together_character_templates.name
        .split(" ")[0];
    setInput((value) => value.replace(/@[^\s@]*$/, `@${first} `));
  };

  const retryOpeningGroup=()=>{
    loadedGroupRef.current=null;
    setError("");
    setLoading(true);
    setGroupLoadAttempt((value)=>value+1);
  };
  if (!params.id) {
    return (
      <EmptyState
        title="Group unavailable"
        body="Open a group from Messages."
      />
    );
  }
  if (loading && !detail) {
    return (
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined}
      >
        <View style={styles.shell}>
          {showConversationRail && snapshot
            ? <ChatConversationRail snapshot={snapshot} activeConversationId={params.id} />
            : null}
          <View style={styles.conversation}>
            <GroupChatLoadingSkeleton />
          </View>
        </View>
      </KeyboardAvoidingView>
    );
  }
  if (!detail) {
    return (
      <View style={styles.shell}>
        {showConversationRail && snapshot
          ? <ChatConversationRail snapshot={snapshot} activeConversationId={params.id} />
          : null}
        <View style={[styles.conversation,Platform.OS==='web'&&width<720&&{paddingBottom:floatingComposerHeight}]}>
          <View style={styles.center}>
            <EmptyState
              title="Group unavailable"
              body={error ? chatErrorPresentation(error).message : "This conversation is no longer available."}
              action="Try again"
              onAction={retryOpeningGroup}
            />
          </View>
        </View>
      </View>
    );
  }
  const headerCharacter=detail.participants[0]?.together_character_instances;
  const headerTemplate=headerCharacter?.together_character_templates;
  const groupPortraitSource=resolveCharacterPortraitSource(headerTemplate,headerCharacter?.together_character_versions,headerTemplate?.slug)??characterAssets[headerTemplate?.slug??'']??characterAssets.maya!;
  const latestHeaderMedia=latestConversationHeaderImage(detail.generatedMedia??[],detail.conversation.id);
  const galleryGeneratedMedia=mergeGeneratedMediaCollections(detail.generatedMedia??[],loadedGalleryMedia);
  const chatGalleryItems=chatMediaGalleryItems(galleryGeneratedMedia,detail.messages,detail.conversation.id,loadedGalleryAttachments);
  const groupWorldName=snapshot?.worlds.find((world) => world.id === detail.conversation.group_world_id)?.name;
  const photoUploadState=photoUploadPresentation(photoUploadPhase);
  const invitePreviewToGroup=async(person:FeaturedCompanion)=>{
    if(!snapshot){setCharacterPreview(null);setError('This group is still loading.');return;}
    let currentSnapshot=snapshot;
    let invited=currentSnapshot.characters.find((item)=>item.character_template_id===person.id||item.together_character_templates.slug===person.slug);
    try{
      if(!invited?.introduced_at&&!invited?.contact_added_at){
        currentSnapshot=await meetCompanion(person.id,'group_invite');
        setSnapshot(currentSnapshot);
        invited=currentSnapshot.characters.find((item)=>item.character_template_id===person.id||item.together_character_templates.slug===person.slug);
      }
      if(!invited)throw new Error(`${person.name} could not be prepared for this group.`);
      const worldId=detail.conversation.group_world_id??characterResidentWorld(currentSnapshot,invited)?.id;
      if(!worldId||characterResidentWorld(currentSnapshot,invited)?.id!==worldId)throw new Error('Group companions must belong to the same world.');
      setCharacterPreview(null);
      navigateGroupSurface(newGroupPrefillHref({currentParticipantIds:detail.participants.map((item)=>item.character_instance_id),invitedCharacterId:invited.id,worldId}));
    }catch(caught){
      setCharacterPreview(null);
      setError(caught instanceof Error?caught.message:`${person.name} could not be invited right now.`);
    }
  };
  return (
    <ChatKeyboardFrame style={styles.screen}>
      <View style={styles.shell}>
        {showConversationRail && snapshot
          ? <ChatConversationRail snapshot={snapshot} activeConversationId={detail.conversation.id} />
          : null}
        <View style={[styles.conversation, Platform.OS === 'web' && width < 720 && { paddingBottom: floatingComposerHeight }]}>
      <GroupAmbientGlow compact={width < 720} />
      {width<720?<MobileChatMediaHeader
        key={detail.conversation.id}
        name={detail.conversation.title??"Group"}
        subtitle={`${groupWorldName?`${groupWorldName} · `:""}${detail.participants.length} companions`}
        portraitSource={groupPortraitSource}
        compactIdentity={<AvatarStack participants={detail.participants} compact />}
        profileAccessibilityLabel="Open group details"
        mediaSource={latestHeaderMedia?.signed_url?{uri:latestHeaderMedia.signed_url}:groupPortraitSource}
        hasMedia={Boolean(latestHeaderMedia)}
        onBack={openMessagesInbox}
        onProfile={()=>setShowDetails(true)}
        onPhoto={openPhotoMenu}
        onMenu={()=>setShowGroupMenu((value)=>!value)}
        mediaCount={chatGalleryItems.length}
        onMedia={()=>setShowChatMedia(true)}
        onFeaturedMedia={latestHeaderMedia?()=>navigateGroupSurface(mediaViewerHref(latestHeaderMedia.id,Platform.OS==="web"?groupConversationWebHref(detail.conversation.id):subscriptionReturnTo)):undefined}
      />:<GroupHeader
        detail={detail}
        worldName={groupWorldName}
        mediaCount={chatGalleryItems.length}
        onBack={openMessagesInbox}
        onMedia={()=>setShowChatMedia(true)}
        onDetails={() => setShowGroupMenu((value) => !value)}
      />}
      <ConnectionBanner sendFailed={detail.messages.some((message)=>message.delivery_status==="failed")} sendScoped={showSendConnectionNotice}/>
      {detail.conversation.metadata?.worldPulseOccurrenceId?<WorldPulseConversationBanner conversationId={detail.conversation.id} continuityId={snapshot?.activeContinuity?.id??''}/>:null}
      {!showRightRail&&activeGroupPlan?<MobileChatContextCard
        identityKey={`${detail.conversation.id}:${activeGroupPlan.id}`}
        name={detail.conversation.title??"the group"}
        accessibilityName={detail.conversation.title??"this group"}
        location={activeGroupPlan.together_locations?.name??snapshot?.locations.find((location)=>location.id===activeGroupPlan.location_id)?.name??"Shared place"}
        activity={`Together now · ${activeGroupPlan.title}`}
        next={{title:activeGroupPlan.title,detail:"Together now",kicker:"GROUP PLAN",onPress:()=>navigateGroupSurface(`/plan/${activeGroupPlan.id}`)}}
      />:null}
      {showActivities&&activeGroupPlan?<Suspense fallback={null}><PlanActivityPicker key={`${detail.conversation.id}:${activeGroupPlan.id}`} currentActivity={activeGroupPlan.activity_key} locationName={activeGroupPlan.together_locations?.name??"Shared place"} options={snapshot?.locations.find(place=>place.id===activeGroupPlan.location_id)?.possible_activities??[]} disabled={replyPending||busy||Boolean(planActionBusyId)} onSave={savePlanActivity} onClose={()=>setShowActivities(false)}/></Suspense>:null}
      {showGroupMenu ? <ConversationOverflowMenu
        title={detail.conversation.title ?? "Group"}
        kind="group"
        hasActivePlan={Boolean(activeGroupPlan&&activeGroupPlan.source!=='date')}
        favorite={groupFavorite}
        favoriteBusy={favoriteBusy}
        pinned={isConversationPinned(detail.conversation)}
        pinBusy={pinBusy}
        memoryLocked={snapshot?.entitlements?.entitlement_keys?.includes("memory_inspector") !== true}
        onClose={() => setShowGroupMenu(false)}
        onDetails={() => { setShowGroupMenu(false); setShowDetails(true); }}
        onMemory={contextParticipant ? () => {
          setShowGroupMenu(false);
          navigateGroupSurface(`/memories?character=${contextParticipant.together_character_instances.together_character_templates.slug}`);
        } : undefined}
        onCreatePlan={() => openGroupPlanner(false)}
        onChangePlan={() => openGroupPlanner(true)}
        onActivity={openActivityPicker}
        onEndPlan={() => activeGroupPlan && requestEndGroupPlan(activeGroupPlan)}
        onFavorite={() => void toggleGroupFavorite()}
        onPin={() => void toggleGroupPinned()}
        onSettings={() => {
          setShowGroupMenu(false);
          setShowChatSettings(true);
        }}
        onFresh={startFreshGroupChat}
        onDelete={deleteGroupConversation}
      /> : null}
      <Modal animationType="fade" transparent visible={showPlans} onRequestClose={() => setShowPlans(false)}>
        <View style={styles.plannerModalRoot}>
          <ScrollView style={styles.plannerModalScroll} contentContainerStyle={styles.plannerModalContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {snapshot && anchorParticipant ? <PlanSelection
              snapshot={snapshot}
              character={anchorParticipant.together_character_instances}
              scopedLocationId={scopedPlannerLocation?.id}
              currentLocationId={null}
              initialActivityKey={params.activity}
              mode={switchPlanId ? "switch" : "create"}
              currentPlan={switchPlanId ? groupPlans.find((plan) => plan.id === switchPlanId) ?? null : null}
              proposal={pendingGroupActionId ? detail.conversationActions.find((action) => action.id === pendingGroupActionId) : undefined}
              initialTimingChoice={switchPlanId ? "now" : undefined}
              interests={[...(snapshot.profile?.interests ?? []), ...detail.participants.flatMap((participant) => participant.together_character_instances.together_character_versions.interests ?? [])]}
              companionLabel={groupPlanLabel}
              pluralCompanions
              participants={detail.participants.map((participant) => participant.together_character_instances)}
              plannerWorldId={detail.conversation.group_world_id}
              plannerConversationId={detail.conversation.id}
              busy={busy}
              error={error}
              onPlan={(option, timing) => void saveGroupPlan(option, timing)}
              onClose={() => { if (!busy) { setShowPlans(false); setSwitchPlanId(null); setPendingGroupActionId(null); router.setParams({plan:undefined,location:undefined,activity:undefined,switchPlanId:undefined}); } }}
            /> : null}
          </ScrollView>
        </View>
      </Modal>
      <View style={{flex:1,minHeight:0}}><FlatList
        key={groupTimelineReady?params.id:"loading"}
        ref={scrollRef}
        data={groupTimelineReady?groupTimeline:[]}
        keyExtractor={(item) => `${item.kind}:${item.value.id}`}
        style={[styles.timeline,timelineReveal.hidden&&{opacity:0}]}
        accessibilityElementsHidden={timelineReveal.hidden}
        importantForAccessibility={timelineReveal.hidden?"no-hide-descendants":"auto"}
        contentContainerStyle={styles.timelineContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScrollBeginDrag={()=>{cancelInitialBottomPin();forcePinnedUntil.current=0;keepPinnedToBottom.current=false;}}
        onScroll={(event) => {
          const native = event.nativeEvent;
          keepPinnedToBottom.current = shouldKeepChatPinned({
            contentHeight: native.contentSize.height,
            viewportHeight: native.layoutMeasurement.height,
            offsetY: native.contentOffset.y,
          }, initialBottomPinConversation.current===params.id?Number.POSITIVE_INFINITY:forcePinnedUntil.current);
          viewportHeightRef.current=native.layoutMeasurement.height;
          if(params.id)saveChatScrollPosition(params.id,{offsetY:native.contentOffset.y,contentHeight:native.contentSize.height,viewportHeight:native.layoutMeasurement.height,latestMessageAt:latestKnownGroupAt});
          setShowJumpToLatest(initialBottomPinConversation.current!==params.id&&!keepPinnedToBottom.current);
        }}
        onLayout={(event) => {
          viewportHeightRef.current=event.nativeEvent.layout.height;
          if (params.id && keepPinnedToBottom.current &&
            bottomAlignedConversation.current === params.id) {
            setTimeout(() =>
              scrollRef.current?.scrollToEnd({ animated: false }), 0);
          }
        }}
        onContentSizeChange={(_, height) => {
          timelineReveal.settled();
          if (!params.id) return;
          const previousHeight = prependHeightRef.current;
          contentHeightRef.current = height;
          if (previousHeight !== null) {
            prependHeightRef.current = null;
            setTimeout(() => scrollRef.current?.scrollToOffset({ offset: Math.max(0, height - previousHeight), animated: false }), 0);
            return;
          }
          if(pendingScrollRestore.current){
            const saved=pendingScrollRestore.current;
            const offset=restoredChatOffset(saved,height,viewportHeightRef.current||saved.viewportHeight);
            pendingScrollRestore.current=null;
            bottomAlignedConversation.current=params.id;
            setTimeout(()=>scrollRef.current?.scrollToOffset({offset,animated:false}),0);
            return;
          }
          if(initialBottomPinConversation.current===params.id){
            keepPinnedToBottom.current=true;
            scrollRef.current?.scrollToEnd({animated:false});
            bottomAlignedConversation.current=params.id;
            settleInitialBottomPin(params.id);
            return;
          }
          if (bottomAlignedConversation.current !== params.id) {
            keepPinnedToBottom.current = true;
            scrollRef.current?.scrollToEnd({ animated: false });
            bottomAlignedConversation.current = params.id;
            return;
          }
          if (keepPinnedToBottom.current || forcePinnedUntil.current > Date.now()) {
            scrollRef.current?.scrollToEnd({ animated: false });
          }
        }}
        ListHeaderComponent={groupTimelineReady&&detail.hasMoreMessages ? <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load earlier group messages"
          disabled={olderLoading}
          onPress={() => void loadOlderMessages()}
          style={({ pressed }) => [styles.earlierButton, pressed && styles.pressed]}
        >
          <Text style={styles.earlierText}>{olderLoading ? "Loading earlier messages…" : "Load earlier messages"}</Text>
        </Pressable> : null}
        ListEmptyComponent={!groupTimelineReady
          ? loading?<ConversationTimelineSkeleton label={`Loading ${detail.conversation.title??"group"} messages`}/>:<GroupConversationHistoryFailure onRetry={retryOpeningGroup}/>
          : <GroupWelcome
            participants={detail.participants}
            onPrompt={(prompt) => {
              setInput(prompt);
              setError("");
            }}
          />}
        renderItem={({ item, index }) => {
          const previous = groupTimeline[index - 1],
            dayLabel = groupTimelineDayLabel(item.value.created_at, previous?.value.created_at);
          if (item.kind === "event") {
            const plan = groupPlans.find((candidate) => candidate.id === item.value.entity_id);
            return <Fragment key={item.value.id}>
              {dayLabel ? <Text style={styles.day}>{dayLabel}</Text> : null}
              <GroupPlanTimelineEvent
                event={item.value}
                plan={plan}
                participants={detail.participants}
                groupLabel={groupPlanLabel}
                busy={planActionBusyId === plan?.id}
                onOpen={(value) => navigateGroupSurface(`/plan/${value.id}`)}
                onStart={(value) => void startGroupPlan(value)}
                onEnd={requestEndGroupPlan}
                onCancel={cancelGroupPlan}
              />
            </Fragment>;
          }
          if (item.kind === "action") {
            return <Fragment key={item.value.id}>
              {dayLabel ? <Text style={styles.day}>{dayLabel}</Text> : null}
              <GroupLocationPlanSuggestion
                action={item.value}
                participants={detail.participants}
                locationRecord={snapshot?.locations.find((location) => location.id === item.value.payload.locationId)}
                busy={planActionBusyId === item.value.id}
                onAccept={(timing) => void acceptGroupPlanSuggestion(item.value, timing)}
                onChange={() => openGroupSuggestionPlanner(item.value)}
                onDismiss={() => void dismissGroupPlanSuggestion(item.value)}
              />
            </Fragment>;
          }
          const message = item.value,
            grouped = Boolean(
              previous?.kind === "message" && !dayLabel &&
                shouldGroupChatMessages(previous.value, message),
            );
          const participant = message.role === "assistant"
              ? participantById.get(
                String(
                  message.speaker_character_instance_id ??
                    message.character_instance_id,
                ),
              )
              : undefined,
            offer = visibleMediaOffers.find((item) =>
              item.message_id === message.id &&
              !["declined", "expired"].includes(item.status)
            );
          return (
            <Fragment key={messageRenderKey(message)}>
              {dayLabel ? <Text style={styles.day}>{dayLabel}</Text> : null}
              {message.id===unreadMessageId?<Text accessibilityRole="text" style={[styles.day,{color:colors.rose}]}>NEW</Text>:null}
              <GroupBubble awaitingReply={Boolean(pendingDialogue?.clientRequestId&&pendingDialogue.clientRequestId===message.client_request_id)} photoUploadPhase={pendingImage&&pendingPhotoMessageRequestRef.current===message.client_request_id?photoUploadPhase:undefined}
                quickActions={quickActionPreference.selected}
                quickActionsReady={quickActionPreference.ready}
                onQuickActionsChange={changeQuickActions}
                message={message}
                replyMessage={message.reply_to_message_id?messageById.get(message.reply_to_message_id):undefined}
                participant={participant}
                mentionCharacters={mentionCharacters}
                onCharacterMention={setCharacterPreview}
                grouped={grouped}
                reactions={detail.reactions.filter((reaction) =>
                  reaction.message_id === message.id
                )}
                participants={participantById}
                media={(detail.generatedMedia ?? []).filter((item) =>
                  item.message_id === message.id
                )}
                offer={offer}
                offerBusy={mediaOfferActionBusy(mediaOfferBusy, offer)}
                activeVoiceId={activeVoiceId}
                onVoiceActive={setActiveVoiceId}
                onOfferAccept={(item,paymentMethod) => void acceptMediaOffer(item,paymentMethod)}
                onOfferDecline={(item) => void declineMediaOffer(item)}
                onMediaRetry={(item) => void retryGeneratedMedia(item)}
                onReply={() => setReplyTo(message)}
                voiceEnabled={snapshot?.experienceCapabilities?.voiceNotes !==
                  false}
                memoryManualControl={Boolean(
                  participant &&
                    snapshot?.entitlements?.entitlement_keys?.includes(
                      "memory_manual_control",
                    ),
                )}
                remembered={Boolean(participant&&rememberedMessages.isRemembered(message.id,participant.character_instance_id))}
                favorite={isMessageFavorite(message)}
                canSpice={messageRewrite.available(message)}
                onSpice={()=>messageRewrite.spice(message)}
                onRestore={()=>messageRewrite.restore(message)}
                canContinue={canContinueMessage(message,detail.messages.filter(isVisibleChatMessage))&&!replyPending}
                onFavorite={()=>toggleGroupMessageSaved(message)}
                onContinue={()=>send("Keep talking among yourselves for a moment.",true)}
                hasActivePlan={Boolean(activeGroupPlan&&activeGroupPlan.source!=='date')}
                onActivity={openActivityPicker}
                onPlan={()=>activeGroupPlan&&activeGroupPlan.source!=='date'?requestEndGroupPlan(activeGroupPlan):openGroupPlanner(false)}
                onPhoto={openPhotoMenu}
                onCopied={()=>{setMemorySavedNotice(null);setCopyNotice((current)=>(current??0)+1);}}
                onRemember={participant
                  ? async () => {
                    const characterInstanceId = participant.character_instance_id;
                    const memoryId = rememberedMessages.memoryIdFor(message.id, characterInstanceId);
                    if (memoryId) {
                      await mutateMemory({ action: 'forget', memoryId });
                      rememberedMessages.unmarkRemembered(message.id, characterInstanceId);
                      void refresh().catch(() => {});
                      return;
                    }
                    const saved = await rememberMessage(message.id, characterInstanceId);
                    rememberedMessages.markRemembered(message.id, characterInstanceId, saved.id);
                    setCopyNotice(null);
                    setMemorySavedNotice({
                      id: Date.now(),
                      name: participant.together_character_instances.together_character_templates.name,
                      characterSlug: participant.together_character_instances.together_character_templates.slug,
                    });
                    void refresh().catch(() => {});
                  }
                  : undefined}
                onDeletePhoto={deleteSharedPhoto}
                onRetry={message.delivery_status==="failed"?(message.provider_metadata?.optimisticPhoto===true?(pendingImage&&pendingPhotoMessageRequestRef.current===message.client_request_id?()=>void sendPrepared():undefined):message.content!=="[Photo]"?()=>void send(message.content,false,message.client_request_id??undefined,message.id,message):undefined):undefined}
                onEditFailed={message.delivery_status==="failed"?()=>{setDetail((current)=>current?{...current,messages:current.messages.filter((item)=>item.id!==message.id)}:current);setInput(message.content==="[Photo]"?"":message.content);setError("");}:undefined}
                onDiscardFailed={message.delivery_status==="failed"?()=>{setDetail((current)=>current?{...current,messages:current.messages.filter((item)=>item.id!==message.id)}:current);if(input.trim()===message.content.trim())setInput("");setError("");}:undefined}
                textStyle={messageTypography}
                bubbleColors={bubbleColors}
              />
            </Fragment>
          );
        }}
        ListFooterComponent={groupTimelineReady?<>
        {visibleMediaOffers.filter((offer) =>
          offer.status === "pending" && !offer.message_id
        ).map((offer) => (
          <ChatPhotoRequestCard
            key={offer.id}
            offer={offer}
            media={photoMediaForOffer(detail.generatedMedia ?? [],offer.generated_media_id)}
            busy={mediaOfferActionBusy(mediaOfferBusy, offer)}
            onAccept={(paymentMethod) => void acceptMediaOffer(offer,paymentMethod)}
            onDecline={() => void declineMediaOffer(offer)}
            onBuyCredits={() => navigateGroupSurface(creditsSubscriptionHref)}
            readyContentFit="contain"
            onRetry={offer.generated_media_id&&(detail.generatedMedia??[]).find((item)=>item.id===offer.generated_media_id)?.status==='failed'?()=>{const failed=(detail.generatedMedia??[]).find((item)=>item.id===offer.generated_media_id);if(failed)void retryGeneratedMedia(failed);}:undefined}
          />
        ))}
        {replyDrafts.drafts.map(draft=><View key={draft.replyKey} style={{marginVertical:8,marginHorizontal:16,padding:14,borderRadius:18,backgroundColor:colors.surface}}><Text style={{color:colors.rose,fontWeight:'600',marginBottom:6}}>{draft.speakerName}</Text><Text style={[messageTypography,{color:colors.text}]}>{draft.text}</Text></View>)}
        {typing.filter(person=>!replyDrafts.drafts.some(draft=>draft.characterInstanceId===person.id)).map((person) => <ChatTypingIndicator key={person.id} name={person.name}/>) }
        {replyPending&&!typing.length?<ChatTypingIndicator name={detail.participants.find((participant)=>participant.character_instance_id===pendingDialogue?.characterInstanceId)?.together_character_instances.together_character_templates.name??detail.conversation.title??"Someone"}/>:null}
        </>:null}
        initialNumToRender={Math.min(groupTimeline.length,60)}
        maxToRenderPerBatch={12}
        updateCellsBatchingPeriod={24}
        windowSize={9}
        removeClippedSubviews={Platform.OS !== "web"}
      />
      {timelineReveal.hidden?<View pointerEvents="none" style={[StyleSheet.absoluteFill,{alignItems:"center",justifyContent:"center"}]}><ActivityIndicator accessibilityLabel="Opening conversation" color={colors.rose}/></View>:null}</View>
      <JumpToLatestButton visible={showJumpToLatest} bottom={width<720?floatingComposerHeight+12:92} onPress={()=>{if(params.id)clearChatScrollPosition(params.id);settleGroupAtBottom(true);}}/>
      {error&&groupTimelineReady ? <ChatRecoveryNotice conversationId={detail?.conversation.id} error={error} onDismiss={()=>setError("")} /> : null}
      {mentionOptions.length
        ? (
          <FrostedSurface intensity={92} style={styles.mentions}>
            {mentionOptions.map((participant) => (
              <Pressable
                key={participant.id}
                accessibilityRole="button"
                accessibilityLabel={`Mention ${participant.together_character_instances.together_character_templates.name}`}
                onPress={() => selectMention(participant)}
                style={styles.mentionRow}
              >
                <CharacterAvatarForParticipant
                  participant={participant}
                  size={34}
                />
                <Text style={styles.mentionName}>
                  @{participant.together_character_instances
                    .together_character_templates.name.split(" ")[0]}
                </Text>
              </Pressable>
            ))}
          </FrostedSurface>
        )
        : null}
      <GroupRecipientPicker
        participants={detail.participants}
        selection={recipientSelection}
        disabled={replyPending||!groupTimelineReady}
        onSelect={setRecipientSelection}
      />
      {replyTo
        ? (
          <View style={styles.replyPreview}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.replyLabel}>
                Replying to {replyTo.role === "assistant"
                  ? participantById.get(
                    String(
                      replyTo.speaker_character_instance_id ??
                        replyTo.character_instance_id,
                    ),
                  )?.together_character_instances.together_character_templates
                    .name.split(" ")[0]
                  : "your message"}
              </Text>
              <Text numberOfLines={1} style={styles.replyText}>
                {replyTo.content}
              </Text>
            </View>
            <Pressable onPress={() => setReplyTo(null)}>
              <X size={18} color={colors.muted} />
            </Pressable>
          </View>
        )
        : null}
      {pendingImage
        ? (
          <View accessibilityLiveRegion="polite" accessibilityLabel={`Selected photo. ${photoUploadState.label}${photoUploadState.retry?'. Send again to retry.':''}`} style={styles.attachmentPreview}>
            <Image
              source={{ uri: pendingImage.uri }}
              style={styles.attachmentPreviewImage}
              contentFit="contain"
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.attachmentPreviewTitle}>
                {photoUploadState.label}
              </Text>
              <Text style={styles.attachmentPreviewMeta}>
                {Math.max(1, Math.round(pendingImage.byteSize / 1024))} KB
              </Text>
              {photoUploadState.busy?<View accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:Math.round(photoUploadState.progress*100)}} style={styles.attachmentProgressTrack}><View style={[styles.attachmentProgressFill,{width:`${Math.round(photoUploadState.progress*100)}%`}]}/></View>:null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Replace selected photo"
                disabled={replyPending}
                onPress={()=>requestSharePhoto("library")}
                style={styles.attachmentReplaceButton}
              >
                <Text style={styles.attachmentReplaceText}>Replace</Text>
              </Pressable>
              {photoUploadState.retry?<Text style={styles.attachmentRetry}>Tap Send to retry</Text>:null}
            </View>
            {replyPending?<ActivityIndicator color={colors.rose}/>:<Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove selected photo"
              onPress={() => {
                cleanupNormalizedImage(pendingImage.uri);
                setPendingImage(null);
                setPhotoUploadPhase("idle");
                pendingPhotoMessageRequestRef.current=null;
                const optimisticId=pendingPhotoOptimisticMessageIdRef.current;
                if(optimisticId)setDetail((current)=>current?{...current,messages:current.messages.filter((item)=>item.id!==optimisticId)}:current);
                pendingPhotoOptimisticMessageIdRef.current=null;
              }}
              style={styles.attachmentRemoveButton}
            >
              <X size={17} color={colors.text} />
            </Pressable>}
          </View>
        )
        : null}
      {waitingGroupPlan ? <GroupPlanWaitingBar
        plan={waitingGroupPlan}
        locationName={waitingGroupPlan.together_locations?.name ?? snapshot?.locations.find((location) => location.id === waitingGroupPlan.location_id)?.name}
        onDetails={() => navigateGroupSurface(`/plan/${waitingGroupPlan.id}`)}
      /> : joinableGroupPlan ? <GroupPlanJoinBar
        plan={joinableGroupPlan}
        locationName={joinableGroupPlan.together_locations?.name ?? snapshot?.locations.find((location) => location.id === joinableGroupPlan.location_id)?.name}
        busy={planActionBusyId === joinableGroupPlan.id}
        onJoin={() => void startGroupPlan(joinableGroupPlan)}
        onDetails={() => navigateGroupSurface(`/plan/${joinableGroupPlan.id}`)}
      /> : null}
      <ContextCostConfirmation pricing={contextPricing}/>
      <DailyMessageAllowanceNotice allowance={snapshot?.dailyMessageAllowance} onUpgrade={()=>navigateGroupSurface(subscriptionHref({intent:"plans",returnTo:subscriptionReturnTo}))}/>
      <GroupComposer
        compact={width<720}
        conversationId={detail.conversation.id}
        characterInstanceId={String(
          detail.conversation.character_instance_id ??
            detail.participants[0]?.character_instance_id ?? "",
        )}
        groupName={detail.conversation.title ?? "the group"}
        input={input}
        hasPendingImage={Boolean(pendingImage)}
        sending={replyPending}
        ready={groupTimelineReady&&!contextPricing.blocked&&!dailyMessageExhausted}
        stopping={stoppingTurn}
        onChange={setInput}
        onPhoto={openPhotoMenu}
        onSend={() => void sendPrepared()}
        onStop={() => void stopGroupTurn()}
        onDictation={(text) =>
          setInput((current) => mergeDictationTranscript(current, text))}
        onDictationError={setError}
        onDictationStart={() => setActiveVoiceId(null)}
        onFocus={onMobileComposerFocus}
        onFrameLayout={(height)=>setFloatingComposerHeight((current)=>current===height?current:height)}
      />
      {memorySavedNotice ? <MemorySavedToast key={memorySavedNotice.id} name={memorySavedNotice.name} bottomOffset={floatingComposerHeight+12} onDismiss={() => setMemorySavedNotice(null)} onView={() => navigateGroupSurface(`/memories?character=${memorySavedNotice.characterSlug}`)} /> : null}
      {copyNotice!==null ? <CopyToast key={copyNotice} bottomOffset={floatingComposerHeight+12} onDismiss={()=>setCopyNotice(null)}/> : null}
      <Modal
        animationType="fade"
        transparent
        visible={showPhotoMenu}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setShowPhotoMenu(false)}
      >
        <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':Platform.OS==='android'?'height':undefined}>
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close photo options"
            style={StyleSheet.absoluteFill}
            onPress={() => setShowPhotoMenu(false)}
          />
          <View style={[styles.photoMenu,{paddingBottom:Math.max(16,screenInsets.bottom)}]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.photoMenuHeader}>
              <View>
                <Text style={styles.detailsKicker}>PHOTO</Text>
                <Text style={styles.photoMenuTitle}>Choose what to send</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close photo options"
                onPress={() => setShowPhotoMenu(false)}
                style={styles.close}
              >
                <X size={19} color={colors.text} />
              </Pressable>
            </View>
            <Text style={styles.photoMenuLabel}>CREATE AN IMAGE · CREDITS SHOWN BEFORE GENERATION</Text>
            <View style={styles.photoSubjectGrid}>
              {(detail?.participants ?? []).map((participant) => {
                const selected = photoSubjects.includes(
                    participant.character_instance_id,
                  ),
                  name = participant.together_character_instances
                    .together_character_templates.name.split(" ")[0];
                return (
                  <Pressable
                    key={participant.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() =>
                      togglePhotoSubject(participant.character_instance_id)}
                    style={[
                      styles.photoSubject,
                      selected && styles.photoSubjectSelected,
                    ]}
                  >
                    <CharacterAvatarForParticipant
                      participant={participant}
                      size={42}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.photoSubjectName,
                        selected && styles.photoSubjectNameSelected,
                      ]}
                    >
                      {name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.photoQuickRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={photoSubjects.length===2?'Request a photo of both selected companions':'Request a photo of the selected companion'}
                disabled={!photoSubjects.length || photoRequestBusy || replyPending}
                onPress={() => void requestGroupPhoto()}
                style={[
                  styles.photoRequestButton,
                  (!photoSubjects.length || photoRequestBusy || replyPending) && { opacity: .45 },
                ]}
              >
                {photoRequestBusy
                  ? <ActivityIndicator color="#fff" />
                  : <Camera size={18} color="#fff" />}
                <Text style={styles.photoRequestButtonText}>
                  {photoSubjects.length === 2 ? "Photo together" : "Send me a photo"}
                </Text>
              </Pressable>
              {Platform.OS==='web'?<Pressable
                testID="group-photo-spicy-toggle"
                accessibilityRole="switch"
                accessibilityLabel="Unlock adult group photo generation"
                accessibilityHint="Changes only the quick photo request."
                accessibilityState={{checked:photoSpicyUnlocked}}
                onPress={()=>{
                  const unavailable=spicyUnavailableCopy(Platform.OS);
                  if(unavailable){Alert.alert(unavailable.title,unavailable.message);return;}
                  if(detail?.participants.some((participant)=>Number(participant.together_character_instances.together_character_templates.age)<18)){
                    setPhotoMenuError('Adult photos require everyone in the group to be an adult.');
                    return;
                  }
                  setPhotoMenuError('');
                  setPhotoSpicyUnlocked((current)=>!current);
                }}
                style={[styles.photoSpicyToggle,photoSpicyUnlocked&&styles.photoSpicyToggleActive]}
              ><Text style={styles.photoSpicyEmoji}>🌶️</Text></Pressable>:null}
            </View>
            {photoMenuError?<Text accessibilityLiveRegion="polite" style={styles.photoMenuError}>{photoMenuError}</Text>:null}
            <Text style={styles.photoPromptLabel}>CUSTOM PROMPT</Text>
            <View style={styles.photoPromptRow}>
              <TextInput
                accessibilityLabel="Describe the exact group photo you want"
                value={photoDescription}
                onChangeText={setPhotoDescription}
                onSubmitEditing={()=>{if(photoDescription.trim())void requestGroupPhoto(photoDescription);}}
                placeholder="Describe what you want…"
                placeholderTextColor={colors.dimmed}
                maxLength={320}
                returnKeyType="send"
                style={styles.photoPromptInput}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Request this group photo"
                accessibilityState={{disabled:!photoDescription.trim()||!photoSubjects.length||photoRequestBusy||replyPending}}
                disabled={!photoDescription.trim()||!photoSubjects.length||photoRequestBusy||replyPending}
                onPress={()=>void requestGroupPhoto(photoDescription)}
                style={[styles.photoPromptSubmit,(!photoDescription.trim()||!photoSubjects.length||photoRequestBusy||replyPending)&&{opacity:.45}]}
              ><Send size={17} color="#fff"/></Pressable>
            </View>
            <View style={styles.photoMenuDivider} />
            <Text style={styles.photoMenuLabel}>SHARE A PHOTO</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose a photo from your library"
              onPress={() => void requestSharePhoto("library")}
              style={styles.photoUploadButton}
            >
              <Upload size={18} color={colors.rose} />
              <View style={{ flex: 1 }}>
                <Text style={styles.photoUploadTitle}>Upload photo</Text>
                <Text style={styles.photoUploadCopy}>
                  Share one private photo and an optional caption with the group. No credits.
                </Text>
              </View>
              <ChevronRight size={18} color={colors.dimmed} />
            </Pressable>
            {Platform.OS!=="web"?<Pressable accessibilityRole="button" accessibilityLabel="Take a photo" onPress={()=>void requestSharePhoto("camera")} style={styles.photoUploadButton}><Camera size={18} color={colors.rose}/><View style={{flex:1}}><Text style={styles.photoUploadTitle}>Take photo</Text><Text style={styles.photoUploadCopy}>Use your camera, then review it before sending.</Text></View><ChevronRight size={18} color={colors.dimmed}/></Pressable>:null}
            </ScrollView>
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>
      <ConversationMediaGalleryModal
        visible={showChatMedia}
        items={chatGalleryItems}
        generatedMedia={galleryGeneratedMedia}
        title={detail.conversation.title??"Group"}
        loading={galleryLoading}
        error={galleryError}
        onRetry={()=>void loadChatGallery()}
        onOpenGenerated={(mediaId)=>navigateGroupSurface(mediaViewerHref(mediaId,Platform.OS==="web"?groupConversationWebHref(detail.conversation.id):subscriptionReturnTo))}
        onClose={()=>setShowChatMedia(false)}
      />
      <PhotoSharingPaywallModal visible={showPhotoPaywall} onClose={()=>setShowPhotoPaywall(false)} onUpgrade={()=>{setShowPhotoPaywall(false);navigateGroupSurface(photoSharingSubscriptionHref);}}/>
      <GroupManagementModal
        visible={showDetails}
        detail={detail}
        snapshot={snapshot}
        busy={busy}
        onClose={() => setShowDetails(false)}
        onBusy={setBusy}
        onChanged={(next) => {
          setDetail(next);
          if (next.settings.responseMode === "choose_speaker" && recipientSelection === "automatic") {
            setRecipientSelection(next.participants[0]?.character_instance_id ?? "automatic");
          }
        }}
        onArchived={async () => {
          await refresh();
          if(Platform.OS==="web")navigateGroupSurface("/chat-tab?messages=1","replace");
          else if(router.canGoBack())router.back();
          else router.replace(MESSAGES_INBOX_ROUTE as never);
        }}
      />
      <GroupChatSettingsModal
        visible={showChatSettings}
        conversation={detail.conversation}
        settings={detail.settings}
        onClose={() => setShowChatSettings(false)}
        onSaved={(conversation, settings) => {
          setDetail((current) => current
            ? { ...current, conversation, settings }
            : current);
          if (
            settings.responseMode === "choose_speaker" &&
            recipientSelection === "automatic"
          ) {
            setRecipientSelection(
              detail.participants[0]?.character_instance_id ?? "automatic",
            );
          }
        }}
      />
      <CharacterProfilePreviewModal companion={characterPreview} onClose={()=>setCharacterPreview(null)} onViewProfile={(person)=>{setCharacterPreview(null);navigateGroupSurface(`/character/${person.slug}`);}} onInviteToGroup={invitePreviewToGroup} />
        </View>
        {showRightRail && contextParticipant && snapshot
          ? <GroupContextRail
            snapshot={snapshot}
            detail={detail}
            participant={contextParticipant}
            activePlan={activeGroupPlan}
            onCycle={(direction) => {
              const currentIndex = Math.max(0, detail.participants.findIndex(
                (item) => item.character_instance_id ===
                  contextParticipant.character_instance_id,
              ));
              const nextIndex = (currentIndex + direction +
                detail.participants.length) % detail.participants.length;
              setContextParticipantId(
                detail.participants[nextIndex]!.character_instance_id,
              );
            }}
            onSelect={setContextParticipantId}
            onPlan={() => openGroupPlanner(false)}
          />
          : null}
      </View>
    </ChatKeyboardFrame>
  );
}

function GroupComposer({
  compact,
  conversationId,
  characterInstanceId,
  groupName,
  input,
  hasPendingImage,
  sending,
  ready,
  stopping,
  onChange,
  onPhoto,
  onSend,
  onStop,
  onDictation,
  onDictationError,
  onDictationStart,
  onFocus,
  onFrameLayout,
}: {
  compact: boolean;
  conversationId: string;
  characterInstanceId: string;
  groupName: string;
  input: string;
  hasPendingImage: boolean;
  sending: boolean;
  ready: boolean;
  stopping: boolean;
  onChange: (value: string) => void;
  onPhoto: () => void;
  onSend: () => void;
  onStop: () => void;
  onDictation: (value: string) => void;
  onDictationError: (value: string) => void;
  onDictationStart: () => void;
  onFocus?: () => void;
  onFrameLayout?: (height: number) => void;
}) {
  const insets=useSafeAreaInsets();
  const [composerFocused, setComposerFocused] = useState(false);
  const dictation = useChatDictation({
      conversationId,
      characterInstanceId,
      disabled: sending || !ready || !characterInstanceId,
      onBeforeStart: onDictationStart,
      onTranscript: onDictation,
      onError: onDictationError,
    }),
    dictationBusy = dictation.phase !== "idle",
    overLimit = input.length > MESSAGE_CHARACTER_LIMIT,
    sendDisabled = stopping || !ready || (!sending && (dictationBusy || overLimit ||
      (!input.trim() && !hasPendingImage)));
  return (
    <ChatComposerFrame owner="group" floating={compact} bottomInset={insets.bottom} onLayout={(event)=>{onFrameLayout?.(Math.ceil(event.nativeEvent.layout.height));if(Platform.OS==='web'&&compact&&document.activeElement?.id==='group-chat-message-composer')onFocus?.();}} style={styles.composerWrap}>
      <View style={styles.composer}>
        <View style={[
          styles.composerInputShell,
          composerFocused && styles.composerInputFocused,
          compact && styles.composerInputFloating,
        ]}>
          <GroupMediaButton
            name={groupName}
            disabled={sending || !ready || dictationBusy}
            onPress={onPhoto}
          />
          <TextInput
            nativeID="group-chat-message-composer"
            accessibilityLabel="Message group"
            value={input}
            onChangeText={onChange}
            onFocus={() => { setComposerFocused(true); onFocus?.(); }}
            onBlur={() => setComposerFocused(false)}
            onKeyPress={(event) => {
              const nativeEvent = event.nativeEvent as typeof event.nativeEvent & {
                shiftKey?: boolean;
                isComposing?: boolean;
              };
              const intent = {
                platform: Platform.OS,
                key: nativeEvent.key,
                shiftKey: nativeEvent.shiftKey,
                isComposing: nativeEvent.isComposing,
                hasContent: Boolean(input.trim() || hasPendingImage),
                disabled: sending || sendDisabled,
              };
              if (!shouldConsumeComposerEnter(intent)) return;
              event.preventDefault();
              if (shouldSendComposerOnEnter(intent)) onSend();
            }}
            editable={ready && !dictationBusy}
            placeholder={dictation.phase === "recording"
              ? "Listening…"
              : dictation.phase === "transcribing"
              ? "Turning voice into text…"
              : compact ? "Message…" : `Message ${groupName}…`}
            placeholderTextColor={colors.dimmed}
            multiline
            textAlignVertical="top"
            style={styles.composerInput}
          />
          <GroupDictationButton
            phase={dictation.phase}
            elapsedMs={dictation.elapsedMs}
            disabled={sending || !ready}
            onPress={() => void dictation.toggle()}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={sending ? "Stop group reply" : "Send message"}
          disabled={sendDisabled}
          onPress={sending ? onStop : onSend}
          style={[
            styles.send,
            sendDisabled && styles.sendDisabled,
          ]}
        >
          {stopping
            ? <ActivityIndicator color="#fff" size="small" />
            : sending
            ? <Square size={13} color="#fff" fill="#fff" />
            : <Send size={19} color="#fff" />}
        </Pressable>
      </View>
      <MessageCharacterCounter value={input} />
    </ChatComposerFrame>
  );
}

function GroupMediaButton({
  name,
  disabled,
  onPress,
}: {
  name: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, {
          toValue: 1,
          duration: 1500,
          useNativeDriver: Platform.OS!=='web',
        }),
        Animated.timing(glow, {
          toValue: 0,
          duration: 1500,
          useNativeDriver: Platform.OS!=='web',
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open photo options for ${name}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.mediaButton,
        pressed && styles.mediaButtonPressed,
        disabled && styles.sendDisabled,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.mediaButtonGlow,
          {
            opacity: glow.interpolate({
              inputRange: [0, 1],
              outputRange: [.28, .72],
            }),
            transform: [{
              scale: glow.interpolate({
                inputRange: [0, 1],
                outputRange: [.9, 1.16],
              }),
            }],
          },
        ]}
      />
      <ImagePlus size={21} color="#E5D7FF" strokeWidth={1.7} />
    </Pressable>
  );
}

function GroupDictationButton({
  phase,
  elapsedMs,
  disabled,
  onPress,
}: {
  phase: ChatDictationPhase;
  elapsedMs: number;
  disabled: boolean;
  onPress: () => void;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (phase !== "recording") {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 650,
          useNativeDriver: Platform.OS!=='web',
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 650,
          useNativeDriver: Platform.OS!=='web',
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [phase, pulse]);
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000)),
    label = phase === "recording"
      ? `Stop voice-to-text recording. ${Math.floor(seconds / 60)} minutes ${
        seconds % 60
      } seconds.`
      : phase === "transcribing"
      ? "Turning voice into text."
      : "Start voice-to-text.",
    buttonDisabled = phase === "transcribing" ||
      (phase === "idle" && disabled);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{
        disabled: buttonDisabled,
        busy: phase === "transcribing",
      }}
      disabled={buttonDisabled}
      onPress={onPress}
      style={[
        styles.dictationButton,
        phase === "recording" && styles.dictationRecording,
        buttonDisabled && styles.sendDisabled,
      ]}
    >
      {phase === "recording"
        ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.dictationPulse,
              {
                opacity: pulse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [.18, .52],
                }),
                transform: [{
                  scale: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [.82, 1.12],
                  }),
                }],
              },
            ]}
          />
        )
        : null}
      {phase === "transcribing"
        ? <ActivityIndicator color="#D9C7FF" size="small" />
        : phase === "recording"
        ? <Square size={13} color="#fff" fill="#fff" />
        : <Mic size={20} color="#D9C7FF" strokeWidth={1.9} />}
    </Pressable>
  );
}

function GroupAmbientGlow({ compact }: { compact: boolean }) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.glowLayer}
    >
      <View
        style={[
          styles.glowOrb,
          styles.glowRose,
          compact && styles.glowRoseCompact,
        ]}
      />
      <View
        style={[
          styles.glowOrb,
          styles.glowViolet,
          compact && styles.glowVioletCompact,
        ]}
      />
      <View
        style={[
          styles.glowOrb,
          styles.glowCenter,
          compact && styles.glowCenterCompact,
        ]}
      />
    </View>
  );
}

function GroupHeader(
  { detail, worldName, mediaCount, onBack, onMedia, onDetails }: {
    detail: GroupDetail;
    worldName?: string;
    mediaCount: number;
    onBack: () => void;
    onMedia: () => void;
    onDetails: () => void;
  },
) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={Platform.OS === 'web' ? 'Back to Messages' : 'Back'}
        onPress={onBack}
        style={styles.headerButton}
      >
        <ChevronLeft size={25} color={colors.text} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Open group details" onPress={onDetails} style={styles.headerMain}>
        <AvatarStack participants={detail.participants} />
        <View style={styles.headerCopy}>
          <Text numberOfLines={1} style={styles.headerTitle}>
            {detail.conversation.title}
          </Text>
          <Text style={styles.headerSub}>
            {worldName ? `${worldName} · ` : ""}
            {detail.participants.length} companions
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open group conversation media${mediaCount?`, ${mediaCount} items`:""}`}
        onPress={onMedia}
        style={styles.headerButton}
      >
        <Images size={19} color={colors.text}/>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Group details"
        onPress={onDetails}
        style={styles.headerButton}
      >
        <MoreHorizontal size={21} color={colors.text} />
      </Pressable>
    </View>
  );
}
function GroupLocationPlanSuggestion({action,participants,locationRecord,busy,onAccept,onChange,onDismiss}:{action:ConversationAction;participants:GroupParticipant[];locationRecord?:Location;busy:boolean;onAccept:(timing:"now"|"in_one_hour")=>void;onChange:()=>void;onDismiss:()=>void}) {
  const location=String(action.payload.location??"that place"),worldSlug=typeof action.payload.worldSlug==="string"?action.payload.worldSlug:undefined,locationSlug=typeof action.payload.locationSlug==="string"?action.payload.locationSlug:undefined;
  const hours=placeHoursStatus(locationRecord?.hours);
  return <View style={styles.groupPlanSuggestion}>
    <View style={styles.groupPlanSuggestionHero}>
      <Image source={locationImageSource(worldSlug,locationRecord??{slug:locationSlug??""})} style={StyleSheet.absoluteFill} contentFit="cover"/>
      <View style={styles.groupPlanSuggestionShade}/>
      <View style={styles.groupPlanSuggestionCopy}><View style={styles.groupPlanSuggestionTop}><Text style={styles.groupPlanEventKicker}>PLAN WITH THE GROUP</Text><Pressable accessibilityLabel="Dismiss group plan suggestion" disabled={busy} onPress={onDismiss} style={styles.groupPlanSuggestionClose}><X size={16} color="#fff"/></Pressable></View><Text style={styles.groupPlanSuggestionTitle}>Go to {location} together?</Text><View style={styles.groupPlanInvitationPeople}><AvatarStack participants={participants}/><Text numberOfLines={1} style={styles.groupPlanSuggestionBody}>{groupCompanionLabel(participants)}</Text></View><Text style={[styles.groupPlanSuggestionBody,hours.state==='open'?styles.groupPlanHoursOpen:hours.state==='closed'?styles.groupPlanHoursClosed:undefined]}>{hours.statusLabel} · {hours.scheduleLabel}</Text></View>
    </View>
    <View style={styles.groupPlanSuggestionActions}><Pressable disabled={busy} onPress={()=>onAccept("now")} style={[styles.groupPlanPrimary,busy&&styles.groupPlanDisabled]}><Text style={styles.groupPlanPrimaryText}>{busy?"SAVING…":"NOW"}</Text></Pressable><Pressable disabled={busy} onPress={()=>onAccept("in_one_hour")} style={styles.groupPlanSecondary}><Text style={styles.groupPlanSuggestionSecondaryText}>IN 1 HOUR</Text></Pressable><Pressable disabled={busy} onPress={onChange} style={styles.groupPlanSuggestionChange}><CalendarDays size={14} color={colors.rose}/><Text style={styles.groupPlanSuggestionChangeText}>PICK ANOTHER TIME</Text></Pressable></View>
  </View>;
}
function GroupPlanTimelineEvent({event,plan,participants,groupLabel,busy,onOpen,onStart,onEnd,onCancel}:{event:ConversationEvent;plan?:SharedPlan;participants:GroupParticipant[];groupLabel:string;busy:boolean;onOpen:(plan:SharedPlan)=>void;onStart:(plan:SharedPlan)=>void;onEnd:(plan:SharedPlan)=>void;onCancel:(plan:SharedPlan)=>void}) {
  if(isPlanLifecycleDividerEvent(event)){
    const direct=planLifecycleDividerLabel(event,groupLabel);
    const action=event.event_type==='plan_created'?'scheduled':event.event_type==='plan_joined'?'started':'ended';
    const label=direct?`Plan ${action} with ${groupLabel}`:null;
    return label?<View><View accessibilityRole="text" accessibilityLabel={label} style={styles.planLifecycleDivider}><View style={styles.planLifecycleLine}/><Text style={styles.planLifecycleText}>{label}</Text><View style={styles.planLifecycleLine}/></View>{plan&&event.event_type!=='plan_completed'?<GroupPlanResponseStrip plan={plan} participants={participants}/>:null}</View>:null;
  }
  const metadata=event.metadata??{},title=String(metadata.title??plan?.title??'Group plan'),starts=String(metadata.startsAt??plan?.starts_at??''),location=String(metadata.location??plan?.together_locations?.name??'');
  const availability=plan?planActionAvailability(plan):null;
  return <View style={styles.groupPlanEvent}>
    <Pressable disabled={!plan} onPress={()=>plan&&onOpen(plan)} style={styles.groupPlanEventMain}>
      <CalendarDays size={18} color={colors.rose}/><View style={{flex:1,minWidth:0}}><Text style={styles.groupPlanEventKicker}>{event.event_type==='plan_cancelled'?'PLAN CANCELLED':event.event_type==='plan_switched'||event.event_type==='plan_rescheduled'?'PLAN CHANGED':'GROUP PLAN'}</Text><Text style={styles.groupPlanEventTitle}>{title}</Text>{starts?<Text style={styles.groupPlanEventMeta}>{new Date(starts).toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}{location?` · ${location}`:''}</Text>:null}</View>{plan?<ChevronRight size={16} color={colors.muted}/>:null}
    </Pressable>
    {plan&&(availability?.primary||availability?.canEnd||availability?.canCancel)?<View style={styles.groupPlanEventActions}>{availability.primary?<Pressable disabled={busy||!availability.primaryEnabled} onPress={()=>onStart(plan)} style={[styles.groupPlanPrimary,(busy||!availability.primaryEnabled)&&styles.groupPlanDisabled]}><Play size={13} color="#fff" fill="#fff"/><Text style={styles.groupPlanPrimaryText}>{busy?'Starting…':'Join plan'}</Text></Pressable>:null}{availability.canEnd?<Pressable disabled={busy} onPress={()=>onEnd(plan)} style={styles.groupPlanSecondary}><Text style={styles.groupPlanDangerText}>End plan</Text></Pressable>:null}{availability.canCancel?<Pressable disabled={busy} onPress={()=>onCancel(plan)} style={styles.groupPlanSecondary}><Text style={styles.groupPlanDangerText}>Cancel plan</Text></Pressable>:null}</View>:null}
  </View>;
}
function GroupPlanResponseStrip({plan,participants}:{plan:SharedPlan;participants:GroupParticipant[]}){
  const responses=participants.filter((participant)=>(plan.participant_instance_ids??[plan.character_instance_id]).includes(participant.character_instance_id)).map((participant)=>({participant,response:plan.participant_responses?.find((item)=>item.character_instance_id===participant.character_instance_id)}));
  if(!responses.length)return null;
  return <View style={styles.groupPlanResponses}>{responses.map(({participant,response})=>{const lateWithoutArrival=plan.status==='active'&&Date.now()>new Date(plan.starts_at).getTime()+5*60000&&response?.response_state!=='arrived';const state=lateWithoutArrival?'late':response?.response_state??'going',label=state==='arrived'?'Here':state==='late'?'Late':state==='declined'?'Declined':state==='unavailable'?'Unavailable':'Going';return <View key={participant.character_instance_id} accessibilityLabel={`${participant.together_character_instances.together_character_templates.name}: ${label}`} style={styles.groupPlanResponse}><CharacterAvatarForParticipant participant={participant} size={25}/><View style={[styles.groupPlanResponseDot,['going','arrived'].includes(state)?styles.groupPlanResponseReady:state==='late'?styles.groupPlanResponseLate:styles.groupPlanResponseUnavailable]}/><Text numberOfLines={1} style={styles.groupPlanResponseText}>{participant.together_character_instances.together_character_templates.name.split(' ')[0]} · {label}</Text></View>;})}</View>;
}
function GroupPlanWaitingBar({plan,locationName,onDetails}:{plan:SharedPlan;locationName?:string;onDetails:()=>void}) {
  const startsAt=plan.starts_at?new Date(plan.starts_at):null;
  return <Pressable accessibilityRole="button" accessibilityLabel={`Open upcoming group plan, ${plan.title}`} onPress={onDetails} style={styles.groupPlanBar}><View style={styles.groupPlanBarIcon}><CalendarDays size={17} color={colors.rose}/></View><View style={{flex:1,minWidth:0}}><Text style={styles.groupPlanBarKicker}>YOU’RE EARLY</Text><Text numberOfLines={1} style={styles.groupPlanBarTitle}>{plan.title}</Text><Text numberOfLines={1} style={styles.groupPlanBarMeta}>{locationName??'Shared place'}{startsAt?` · begins ${startsAt.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`:' · waiting for the group'}</Text></View><ChevronRight size={16} color={colors.muted}/></Pressable>;
}
function GroupPlanJoinBar({plan,locationName,busy,onJoin,onDetails}:{plan:SharedPlan;locationName?:string;busy:boolean;onJoin:()=>void;onDetails:()=>void}) {
  return <View style={styles.groupPlanBar}><View style={styles.groupPlanBarIcon}><CalendarDays size={17} color={colors.rose}/></View><Pressable accessibilityRole="button" accessibilityLabel={`Open group plan, ${plan.title}`} onPress={onDetails} style={{flex:1,minWidth:0}}><Text style={styles.groupPlanBarKicker}>GROUP PLAN</Text><Text numberOfLines={1} style={styles.groupPlanBarTitle}>{plan.title}</Text><Text numberOfLines={1} style={styles.groupPlanBarMeta}>{locationName??'Shared place'} · ready to start</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`Join group plan, ${plan.title}`} disabled={busy} onPress={onJoin} style={[styles.groupPlanJoin,busy&&styles.groupPlanDisabled]}>{busy?<ActivityIndicator size="small" color="#fff"/>:<Play size={13} color="#fff" fill="#fff"/>}<Text style={styles.groupPlanPrimaryText}>{busy?'Joining…':'Join'}</Text></Pressable></View>;
}
function AvatarStack({ participants, compact = false }: { participants: GroupParticipant[]; compact?: boolean }) {
  return (
    <View style={[styles.avatarStack, compact && { width: 54, height: 34 }]}>
      {participants.slice(0, 3).map((participant, index) => (
        <View
          key={participant.id}
          style={[styles.avatarStackItem, {
            left: index * (compact ? 11 : 14),
            zIndex: 3 - index,
          }]}
        >
          <CharacterAvatarForParticipant participant={participant} size={compact ? 30 : 34} />
        </View>
      ))}
    </View>
  );
}
function CharacterAvatarForParticipant(
  { participant, size }: { participant: GroupParticipant; size: number },
) {
  const character = participant.together_character_instances,
    template = character.together_character_templates;
  return (
    <CharacterAvatar
      slug={template.slug}
      name={template.name}
      template={template}
      version={character.together_character_versions}
      size={size}
    />
  );
}
function GroupContextRail({
  snapshot,
  detail,
  participant,
  activePlan,
  onCycle,
  onSelect,
  onPlan,
}: {
  snapshot: Snapshot;
  detail: GroupDetail;
  participant: GroupParticipant;
  activePlan: SharedPlan | null;
  onCycle: (direction: -1 | 1) => void;
  onSelect: (characterInstanceId: string) => void;
  onPlan: () => void;
}) {
  const character = participant.together_character_instances,
    template = character.together_character_templates,
    currentIndex = Math.max(0, detail.participants.findIndex((item) =>
      item.character_instance_id === participant.character_instance_id
    )),
    location = character.current_location_id
      ? snapshot.locations.find((item) => item.id === character.current_location_id)
          ?.name ?? "Home"
      : "Home",
    memories = snapshot.memories.filter((item) =>
      item.character_instance_id === character.id
    ).slice(0, 3),
    memoryInspector = snapshot.entitlements?.entitlement_keys?.includes(
      "memory_inspector",
    ) === true,
    memoryCount = snapshot.memoryCounts?.[character.id] ?? memories.length,
    story = snapshot.storyArcs?.find((item) =>
      item.character_instance_id === character.id && item.status === "active"
    ),
    plans = [...new Map([
      ...detail.sharedPlans,
      ...snapshot.sharedPlans,
    ].map((plan) => [plan.id, plan])).values()].filter((plan) =>
      (plan.participant_instance_ids ?? [plan.character_instance_id]).includes(
        character.id,
      ) && ["scheduled", "active"].includes(plan.status)
    ).sort((left, right) =>
      new Date(left.starts_at ?? 0).getTime() -
      new Date(right.starts_at ?? 0).getTime()
    ),
    nextPlan = activePlan ?? plans[0] ?? null,
    portrait = resolveCharacterPortraitSource(
      template,
      character.together_character_versions,
      template.slug,
    );
  return (
    <ScrollView
      style={styles.rightRail}
      contentContainerStyle={styles.rightRailContent}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.memberNavigator}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous group member"
          onPress={() => onCycle(-1)}
          style={styles.memberCycleButton}
        >
          <ChevronLeft size={15} color={colors.text} />
        </Pressable>
        <Text style={styles.memberCounter}>
          {currentIndex + 1} OF {detail.participants.length}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next group member"
          onPress={() => onCycle(1)}
          style={styles.memberCycleButton}
        >
          <ChevronRight size={15} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.memberStrip}
      >
        {detail.participants.map((item) => {
          const selected = item.character_instance_id === character.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`Show ${item.together_character_instances.together_character_templates.name}`}
              accessibilityState={{ selected }}
              onPress={() => onSelect(item.character_instance_id)}
              style={[styles.memberThumb, selected && styles.memberThumbActive]}
            >
              <CharacterAvatarForParticipant participant={item} size={27} />
            </Pressable>
          );
        })}
      </ScrollView>
      {portrait
        ? (
          <Image
            source={portrait}
            style={styles.contextPortrait}
            contentFit="cover"
            contentPosition="top"
          />
        )
        : (
          <View style={styles.contextPortraitFallback}>
            <CharacterAvatarForParticipant participant={participant} size={72} />
          </View>
        )}
      <Text style={styles.contextName}>{template.name}</Text>
      <Text style={styles.contextBio}>
        {template.occupation} · {groupRelationshipLabel(character.relationship_stage)}
      </Text>

      {nextPlan
        ? (
          <GroupContextSection title={nextPlan.status === "active" ? "TOGETHER NOW" : "NEXT TOGETHER"}>
            <Pressable
              onPress={() => navigateGroupSurface(`/plan/${nextPlan.id}`)}
            >
              <GroupContextLine
                icon={<CalendarDays size={15} color={colors.rose} />}
                title={nextPlan.title}
                body={nextPlan.status === "active"
                  ? nextPlan.together_locations?.name ?? "Group plan in progress"
                  : `${new Date(nextPlan.starts_at).toLocaleString([], {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}${nextPlan.together_locations?.name
                    ? ` · ${nextPlan.together_locations.name}`
                    : ""}`}
              />
            </Pressable>
          </GroupContextSection>
        )
        : null}

      <GroupContextSection title={`${template.name.split(" ")[0]!.toUpperCase()} RIGHT NOW`}>
        <GroupContextLine
          icon={<MapPin size={15} color={colors.warm} />}
          title={location === "Home" ? "Home" : `At ${location}`}
          body={naturalizeCharacterActivity(character.current_activity || "Taking some private time",{occupation:character.together_character_templates.occupation})}
        />
      </GroupContextSection>

      {story
        ? (
          <GroupContextSection title="CURRENT STORY">
            <GroupContextLine
              icon={<Sparkles size={15} color={colors.violet} />}
              title={story.together_story_arc_templates?.title ?? "Your story"}
              body={story.together_story_arc_templates?.chapters.find((chapter) =>
                chapter.id === story.current_chapter_id
              )?.title ?? "In progress"}
            />
          </GroupContextSection>
        )
        : null}

      <GroupContextSection title={`WHAT ${template.name.split(" ")[0]!.toUpperCase()} REMEMBERS`}>
        {memoryInspector && memories.length
          ? memories.map((memory) => (
            <Pressable
              key={memory.id}
              onPress={() => navigateGroupSurface(`/memories?character=${template.slug}`)}
              style={styles.contextMemoryLine}
            >
              <Brain size={14} color={memory.pinned ? colors.rose : colors.violet} />
              <Text numberOfLines={2} style={styles.contextCopy}>
                {presentMemoryText(memory.canonical_text, template.name)}
              </Text>
            </Pressable>
          ))
          : memoryInspector
          ? <Text style={styles.contextMuted}>Meaningful details will collect here.</Text>
          : (
            <Pressable
              onPress={() => navigateGroupSurface(`/memories?character=${template.slug}`)}
              style={styles.contextMemoryLine}
            >
              <LockKeyhole size={14} color={colors.violet} />
              <Text style={styles.contextCopy}>
                {memoryCount} saved {memoryCount === 1 ? "detail" : "details"} · Kivelle+
              </Text>
            </Pressable>
          )}
      </GroupContextSection>

      {!activePlan
        ? (
          <Pressable onPress={onPlan} style={styles.contextPlanButton}>
            <CalendarDays size={17} color="#fff" />
            <Text style={styles.contextPlanButtonText}>Plan with the group</Text>
          </Pressable>
        )
        : null}
      <Pressable
        onPress={() => navigateGroupSurface(`/character/${template.slug}`)}
        style={styles.contextSecondaryButton}
      >
        <Text style={styles.contextSecondaryButtonText}>View profile</Text>
        <ChevronRight size={16} color={colors.rose} />
      </Pressable>
      <Pressable
        onPress={() => navigateGroupSurface(`/memories?character=${template.slug}`)}
        style={styles.contextSecondaryButton}
      >
        {memoryInspector
          ? <Brain size={16} color={colors.rose} />
          : <LockKeyhole size={16} color={colors.rose} />}
        <Text style={styles.contextSecondaryButtonText}>
          {memoryInspector ? "Memory Center" : "Memory Center · Kivelle+"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

function GroupContextSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.contextSection}>
      <Text style={styles.contextSectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function GroupContextLine({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <View style={styles.contextLine}>
      <View style={styles.contextLineIcon}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.contextLineTitle}>{title}</Text>
        <Text numberOfLines={2} style={styles.contextCopy}>{body}</Text>
      </View>
    </View>
  );
}

function groupRelationshipLabel(stage: string) {
  return ({
    stranger: "You just met",
    acquaintance: "Getting acquainted",
    friend: "A real friendship",
    flirting: "There is a spark",
    dating: "You are dating",
    exclusive: "Choosing each other",
    long_term: "Building a life",
  } as Record<string, string>)[stage] ?? "Getting closer";
}
function GroupBubble({
  quickActions,
  quickActionsReady,
  onQuickActionsChange,
  message,
  replyMessage,
  participant,
  mentionCharacters,
  onCharacterMention,
  grouped,
  reactions,
  participants,
  media,
  offer,
  offerBusy,
  activeVoiceId,
  onVoiceActive,
  onOfferAccept,
  onOfferDecline,
  onMediaRetry,
  onReply,
  voiceEnabled,
  memoryManualControl,
  remembered,
  favorite,
  canSpice,onSpice,onRestore,
  canContinue,
  onFavorite,
  onContinue,
  onPlan,
  hasActivePlan,
  onActivity,
  onPhoto,
  onRemember,
  onCopied,
  onDeletePhoto,
  onRetry,
  onEditFailed,
  onDiscardFailed,
  textStyle,
  bubbleColors,
}: {
  quickActions: ChatQuickAction[];
  quickActionsReady: boolean;
  onQuickActionsChange: (value: ChatQuickAction[]) => void;
  message: Message;
  replyMessage?: Message;
  participant?: GroupParticipant;
  mentionCharacters: FeaturedCompanion[];
  onCharacterMention: (character: FeaturedCompanion) => void;
  grouped: boolean;
  reactions: MessageReaction[];
  participants: Map<string, GroupParticipant>;
  media: GeneratedMedia[];
  offer?: MediaOffer;
  offerBusy: boolean;
  activeVoiceId: string | null;
  onVoiceActive: (id: string | null) => void;
    onOfferAccept: (offer: MediaOffer,paymentMethod:"credits"|"daily_included") => void;
  onOfferDecline: (offer: MediaOffer) => void;
  onMediaRetry: (media: GeneratedMedia) => void;
  onReply: () => void;
  voiceEnabled: boolean;
  memoryManualControl: boolean;
  remembered: boolean;
  favorite: boolean;
  canSpice: boolean;
  onSpice:()=>void|Promise<void>;
  onRestore:()=>void|Promise<void>;
  canContinue: boolean;
  onFavorite: () => void | Promise<void>;
  onContinue: () => void | Promise<void>;
  onPlan: () => void;
  hasActivePlan: boolean;
  onActivity: () => void;
  onPhoto: () => void;
  onRemember?: () => Promise<void>;
  onCopied: () => void;
  onDeletePhoto:(attachment:ConversationAttachment)=>void;
  onRetry?:()=>void;
  onEditFailed?:()=>void;
  onDiscardFailed?:()=>void;
  awaitingReply?:boolean;
  photoUploadPhase?:PhotoUploadPhase;
  textStyle: { fontSize: number; lineHeight: number };
  bubbleColors: { user: ChatBubbleColor; companion: ChatBubbleColor };
}) {
  const opacity = useRef(new Animated.Value(0)).current,
    translate = useRef(new Animated.Value(8)).current;
  const [actionsOpen,setActionsOpen]=useState(false),[reportOpen,setReportOpen]=useState(false),[sharedPhoto,setSharedPhoto]=useState<ConversationAttachment|null>(null);
  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: Platform.OS!=='web',
      }),
      Animated.timing(translate, {
        toValue: 0,
        duration: 220,
        useNativeDriver: Platform.OS!=='web',
      }),
    ]).start();
  }, [opacity, translate]);
  const user = message.role === "user",
    mediaOnly = message.provider_metadata?.mediaOnly === true,
    attachments = message.attachments ??
      message.together_conversation_attachments ?? [],
    images = visibleChatPhotoMedia(media),
    offerMedia = photoMediaForOffer(media,offer?.generated_media_id),
    visibleImages = mediaWithoutActivePhotoOffer(images,offer?offerMedia?.id:null),
    hasMediaSurface = Boolean(
      offer || attachments.length || visibleImages.length,
    ),
    voice = media.find((item) => item.media_type === "voice_note"),
    speakerName =
      participant?.together_character_instances.together_character_templates
        .name.split(" ")[0] ??
        String(message.provider_metadata?.speakerName ?? "Companion"),
    speakerSlug = participant?.together_character_instances.together_character_templates.slug ??
      String(message.provider_metadata?.speakerSlug ?? ""),
    participantNames=new Map([...participants].map(([id,item])=>[id,item.together_character_instances.together_character_templates.name])),
    handoffLabel=groupHandoffLabel(message.provider_metadata,participantNames),
    replyAuthor=replyMessage?groupReplyAuthorLabel(replyMessage,participantNames):null,
    offerPreviewSources =
      (offer?.subject_character_instance_ids?.length
        ? offer.subject_character_instance_ids
        : offer
        ? [offer.character_instance_id]
        : []).map((id) => {
          const subject = participants.get(id)?.together_character_instances;
          return subject
            ? resolveCharacterPortraitSource(
              subject.together_character_templates,
              subject.together_character_versions,
              subject.together_character_templates.slug,
            )
            : undefined;
        }).filter(Boolean) as Array<
          Exclude<ReturnType<typeof resolveCharacterPortraitSource>, undefined>
        >;
  const voiceNote = useGroupVoiceNote(message, speakerName, voice, onVoiceActive, voiceEnabled);
  const bubbleColor = user ? bubbleColors.user : bubbleColors.companion;
  const customBubbleColor = chatBubbleColorHex(bubbleColor);
  const bubbleTextColor = chatBubbleTextColor(bubbleColor);
  const actionItems:MessageActionDefinition[]=[
    ...(canSpice?[{key:'spice',label:'Spice',icon:<Text style={{fontSize:23}}>🌶</Text>,onPress:onSpice},...(message.provider_metadata?.canRestoreOriginal?[{key:'restore',label:'Restore original',icon:<RefreshCw size={23} color={colors.textSecondary}/>,onPress:onRestore}]:[])]:[]),
    {key:'reply',label:'Reply',icon:<MessageCircle size={23} color={colors.textSecondary}/>,onPress:onReply},
    ...(!user&&canContinue?[{key:'continue',label:'Let them talk',icon:<FastForward size={23} color={colors.textSecondary}/>,onPress:onContinue}]:[]),
    ...(memoryManualControl&&onRemember&&!message.id.startsWith('local-')&&message.delivery_status!=='failed'&&message.delivery_status!=='pending'?[{key:'memory',label:remembered?'Saved':'Memory',icon:<Brain size={23} color={remembered?colors.violet:colors.textSecondary} fill={remembered?'rgba(155,99,215,.28)':'transparent'}/>,selected:remembered,onPress:onRemember}]:[]),
    {key:'copy',label:'Copy',icon:<Copy size={23} color={colors.textSecondary}/>,onPress:async()=>{await Clipboard.setStringAsync(message.content);onCopied();}},
    ...(!message.id.startsWith('local-')?[{key:'favorite',label:favorite?'Favorited':'Favorite',icon:<Heart size={23} color={favorite?colors.rose:colors.textSecondary} fill={favorite?colors.rose:'transparent'}/>,selected:favorite,onPress:onFavorite}]:[]),
    ...(!user?[{key:'plan',label:hasActivePlan?'End plan':'Plan with group',icon:<CalendarDays size={23} color={colors.textSecondary}/>,onPress:onPlan},{key:'activity',label:'Do an Activity',icon:<Sparkles size={23} color={colors.textSecondary}/>,disabled:!hasActivePlan,onPress:onActivity},{key:'photo',label:'Group photo',icon:<Camera size={23} color={colors.textSecondary}/>,onPress:onPhoto}]:[]),
    ...(user&&attachments.length&&!message.id.startsWith('local-')?[{key:'delete-photo',label:'Delete photo',icon:<X size={23} color={colors.danger}/>,destructive:true,onPress:()=>onDeletePhoto(attachments[0]!)}]:[]),
    ...(!user&&!message.id.startsWith('local-')?[{key:'report',label:'Report',icon:<Flag size={23} color={colors.muted}/>,onPress:()=>setReportOpen(true)}]:[]),
    ...(message.delivery_status==='failed'&&onRetry?[{key:'retry',label:'Retry send',icon:<RefreshCw size={23} color={colors.rose}/>,onPress:onRetry}]:[]),
  ];
  return (
    <Animated.View
      style={[
        styles.messageRow,
        user ? styles.userRow : styles.assistantRow,
        grouped && styles.groupedRow,
        { opacity, transform: [{ translateY: translate }] },
      ]}
    >
      {!user
        ? (
          <View style={styles.portraitSlot}>
            {!grouped && participant
              ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`View ${speakerName}'s profile`}
                  onPress={() =>
                    navigateGroupSurface(
                      `/character/${participant.together_character_instances.together_character_templates.slug}`,
                    )}
                >
                  <CharacterAvatarForParticipant
                    participant={participant}
                    size={28}
                  />
                </Pressable>
              )
              : null}
          </View>
        )
        : null}
      <View
        style={[
          styles.bubbleWrap,
          hasMediaSurface && styles.mediaBubbleWrap,
          user && { alignItems: "flex-end" },
        ]}
      >
        {!user && !grouped
          ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View ${speakerName}'s profile`}
              onPress={() =>
                participant && navigateGroupSurface(
                  `/character/${participant.together_character_instances.together_character_templates.slug}`,
                )}
            >
              <Text style={styles.speakerName}>{speakerName}</Text>
              {handoffLabel?<Text style={styles.handoffLabel}>{handoffLabel}</Text>:null}
            </Pressable>
          )
          : null}
        {message.content !== "[Photo]" || attachments.length ||
            visibleImages.length || message.delivery_status === 'pending' || message.delivery_status === 'failed'
          ? (
            <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${user?'Your':speakerName} message. Tap for actions.`}
              onPress={()=>setActionsOpen(true)}
              onLongPress={()=>setActionsOpen(true)}
              style={[
                styles.bubble,
                user ? styles.userBubble : styles.assistantBubble,
                customBubbleColor ? { backgroundColor: customBubbleColor } : null,
                message.delivery_status==="failed"&&{borderColor:colors.danger,borderWidth:1},
              ]}
            >
              {replyMessage?<View style={styles.quotedReply}><Text style={styles.quotedReplyLabel}>Replying to {replyAuthor}</Text><Text numberOfLines={2} style={styles.quotedReplyText}>{replyMessage.content==="[Photo]"?"Photo":replyMessage.content}</Text></View>:null}
              {message.content !== "[Photo]"
                ? user
                  ? <Text style={[styles.bubbleText, textStyle, { color: bubbleTextColor }]}>{message.content}</Text>
                  : <CharacterMentionText text={message.content} characters={mentionCharacters} excludeSlug={speakerSlug} onCharacterPress={onCharacterMention} style={[styles.bubbleText,textStyle,{ color: bubbleTextColor }]}/>
                : !attachments.length && !visibleImages.length
                  ? <Text style={[styles.bubbleText, textStyle, { color: bubbleTextColor }]}>Photo</Text>
                  : null}
              {attachments.map((attachment) => (
                <Pressable
                  key={attachment.id}
                  accessibilityRole="button"
                  accessibilityLabel="Open shared photo"
                  onPress={(event) => {
                    event.stopPropagation();
                    if (attachment.signed_url) setSharedPhoto(attachment);
                  }}
                >
                  <Image
                    source={privateStoredImageSource(
                      attachment.signed_url,
                      attachment.storage_path,
                    )}
                    previewSource={privateStoredPreviewSource(attachment.preview_url, attachment.storage_path)}
                    style={styles.sharedImage}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                </Pressable>
              ))}
              {visibleImages.map((item) => (
                <MediaTile
                  key={item.id}
                  media={item}
                  style={styles.sharedImage}
                  showFreeBadge
                  onRetry={() => onMediaRetry(item)}
                  contentFit="contain"
                />
              ))}
              {!user && voiceNote.media ? <VoiceNoteInline
                media={voiceNote.media}
                active={activeVoiceId === voiceNote.media.id}
                onActivate={() => { voiceNote.clearReadyHint(); onVoiceActive(voiceNote.media!.id); }}
                onDeactivate={() => onVoiceActive(null)}
                onRetry={() => void voiceNote.request()}
                onRefresh={() => void voiceNote.refresh()}
                pendingError={voiceNote.failureMessage}
                onPendingRetry={voiceNote.retryPending}
                showReadyHint={voiceNote.readyHint}
              /> : null}
              <View style={styles.messageTimeRow}>
                <Text style={[styles.timestamp, { color: bubbleTextColor, opacity: .58 }]}>
                  {new Date(message.created_at).toLocaleTimeString([], {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
            </Pressable>
            {!user && !mediaOnly ? <MessageQuickActions kind='group' selected={quickActions} ready={quickActionsReady} onChange={onQuickActionsChange} actions={actionItems} voice={voiceNote.media ? null : voiceNote.requestControl} /> : null}
            {voiceNote.requestStatus}
            {voiceNote.purchaseModal}
            </>
          )
          : null}
        {offer
          ? (
            <ChatPhotoRequestCard
              offer={offer}
              media={offerMedia}
              previewSources={offerPreviewSources}
              busy={offerBusy}
                onAccept={(paymentMethod) => onOfferAccept(offer,paymentMethod)}
              onDecline={() => onOfferDecline(offer)}
              onBuyCredits={() => navigateGroupSurface(subscriptionHref({intent:"credits"}))}
              readyContentFit="contain"
              onRetry={media.find((item) =>
                  item.id === offer.generated_media_id
                )?.status === "failed"
                ? () => {
                  const failed = media.find((item) =>
                    item.id === offer.generated_media_id
                  );
                  if (failed) onMediaRetry(failed);
                }
                : undefined}
            />
          )
          : null}
        {message.delivery_status === "failed" && onEditFailed && onDiscardFailed
          ? <FailedMessageRecovery conversationId={message.conversation_id} clientRequestId={message.client_request_id} onRetry={onRetry} onEdit={onEditFailed} onDiscard={onDiscardFailed} />
          : null}
        <View style={styles.bubbleMeta}>
          {reactions.map((reaction) => (
            <View key={reaction.id} style={styles.reaction}>
              <Text>{reaction.reaction}</Text>
              <Text style={styles.reactor}>
                {participants.get(reaction.reactor_character_instance_id)
                  ?.together_character_instances.together_character_templates
                  .name.split(" ")[0]}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <MessageActionSheet contextCredits={typeof (message.provider_metadata?.contextCharge as {credits?:number}|undefined)?.credits==='number'?(message.provider_metadata!.contextCharge as {credits:number}).credits:undefined} visible={actionsOpen} message={message.content} senderName={speakerName} sentAt={message.created_at} userMessage={user} actions={actionItems} onClose={()=>setActionsOpen(false)}/>
      <ReportMessageModal visible={reportOpen} messageId={message.id} onClose={()=>setReportOpen(false)}/>
      {sharedPhoto?.signed_url
        ? (
          <ImageLightbox
            visible
            source={privateStoredImageSource(
              sharedPhoto.signed_url,
              sharedPhoto.storage_path,
            )!}
            accessibilityLabel="Shared photo"
            onClose={() => setSharedPhoto(null)}
          />
        )
        : null}
    </Animated.View>
  );
}

function useGroupVoiceNote(
  message: Message,
  name: string,
  initialMedia: GeneratedMedia | undefined,
  onVoiceActive: (id: string | null) => void,
  enabled: boolean,
) {
  const [media, setMedia] = useState(initialMedia),
    [quote, setQuote] = useState<VoiceNoteQuote | null>(null),
    [busy, setBusy] = useState(false),
    [failureMessage, setFailureMessage] = useState<string|null>(null),
    [pollRetry, setPollRetry] = useState(0),
    [readyHint, setReadyHint] = useState(false);
  const autoplayRequested=useRef(false);
  useEffect(()=>{
    if(initialMedia)setMedia(initialMedia);
  },[initialMedia?.id,initialMedia?.status,initialMedia?.signed_url]);
  useEffect(() => {
    if (!media || media.status === "ready" || media.status === "failed") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const poll = async () => {
      try {
        const result = await refreshVoiceNote(media.id);
        if (cancelled) return;
        setMedia(result.media);
        if (result.media.status === 'ready' && Platform.OS === 'web' && autoplayRequested.current) setReadyHint(true);
        if (result.media.status === 'ready' && Platform.OS !== 'web' && autoplayRequested.current) {
          autoplayRequested.current = false;
          onVoiceActive(result.media.id);
        }
        if (result.media.status === 'ready' || result.media.status === 'failed') {
          if (result.media.status === 'failed') setFailureMessage(result.media.failure_reason_safe ?? 'Voice note generation failed. Tap to retry.');
          return;
        }
      } catch (caught) {
        if (cancelled) return;
        if (attempts >= 2) {
          setFailureMessage(caught instanceof Error ? caught.message : 'Voice note status could not be checked.');
          return;
        }
      }
      attempts += 1;
      if (attempts >= 30) {
        setFailureMessage('Voice is taking longer than expected. Tap to check again.');
        return;
      }
      timer = setTimeout(() => void poll(), 2000);
    };
    timer = setTimeout(() => void poll(), 1600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [media?.id, media?.status, pollRetry, onVoiceActive]);
  const generate = async (hideFuture = false) => {
    setBusy(true);
    setFailureMessage(null);
    autoplayRequested.current = true;
    try {
      if (hideFuture) await hideVoiceNoteConfirmation();
      const result = await requestVoiceNote(message.id, createClientRequestId());
      if(result.status==='not_configured')throw new Error(result.message??"Voice isn't connected yet.");
      if(result.media){
        setMedia(result.media);
        if(result.media.status==='ready' && Platform.OS==='web')setReadyHint(true);
        if(result.media.status==='ready' && Platform.OS !== 'web'){
          autoplayRequested.current=false;
          onVoiceActive(result.media.id);
        }
        if(result.media.status==='failed')setFailureMessage(result.media.failure_reason_safe??'Voice note generation failed. Tap to retry.');
      }else throw new Error('The voice note could not be started.');
      setQuote(null);
    } catch (caught) {
      autoplayRequested.current = false;
      setFailureMessage(caught instanceof Error?caught.message:'The voice note could not be generated.');
    } finally {
      setBusy(false);
    }
  };
  const request = async () => {
    if (!enabled) {
      navigateGroupSurface(subscriptionHref({intent:"voice"}));
      return;
    }
    if (media && media.status !== 'failed') {
      if (media.status === 'ready') {
        setBusy(true);
        try { const result = await refreshVoiceNote(media.id); setMedia(result.media); setFailureMessage(result.media.signed_url ? null : 'Audio could not be loaded. Tap to try again.'); if(result.media.signed_url)setReadyHint(true); }
        catch (caught) { setFailureMessage(caught instanceof Error ? caught.message : 'Audio could not be loaded. Tap to try again.'); }
        finally { setBusy(false); }
      } else {
        setFailureMessage(null);
        setPollRetry((current) => current + 1);
      }
      return;
    }
    setBusy(true);
    setFailureMessage(null);
    try {
      const next = await quoteVoiceNote(message.id);
      if(!next.generationRequired){await generate();}
      else if (await isVoiceNoteConfirmationHidden()) {
        if (next.canAfford) await generate();
        else setQuote(next);
      } else setQuote(next);
    } catch (caught) {
      setFailureMessage(caught instanceof Error?caught.message:'The voice note could not be prepared.');
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => {
    if (!media) return;
    setBusy(true);
    try {
      const result = await refreshVoiceNote(media.id);
      setMedia(result.media);
      setFailureMessage(result.media.status === 'ready' && !result.media.signed_url ? 'Audio could not be loaded. Tap to try again.' : null);
      if (result.media.signed_url && Platform.OS === 'web') setReadyHint(true);
    } catch (caught) {
      setFailureMessage(caught instanceof Error ? caught.message : 'Audio could not be loaded. Tap to try again.');
    } finally {
      setBusy(false);
    }
  };
  return {
    media,
    readyHint,
    failureMessage,
    clearReadyHint: () => setReadyHint(false),
    request,
    refresh,
    retryPending: () => { setFailureMessage(null); setPollRetry((current) => current + 1); },
    requestControl: <Pressable
        accessibilityRole='button'
        accessibilityLabel={`Make voice note for ${name}`}
        disabled={busy}
        onPress={() => void request()}
        style={voiceStyles.listen}
      >
        {busy
          ? <ActivityIndicator size="small" color={colors.rose} />
          : <Volume2 size={13} color={enabled ? colors.rose : colors.muted} />}
      </Pressable>,
    requestStatus: !media && (busy || failureMessage) ? <Text accessibilityLiveRegion='polite' style={voiceStyles.listenText}>{busy ? 'Making voice…' : 'Voice unavailable · Retry'}</Text> : null,
    purchaseModal: quote ? (
      <VoiceNotePurchaseModal
        visible={Boolean(quote)}
        name={name}
        creditCost={quote?.creditCost ?? 0}
        creditBalance={quote?.creditBalance ?? 0}
        shortened={quote?.shortened}
        busy={busy}
        onClose={() => setQuote(null)}
        onConfirm={(hide) => void generate(hide)}
        onBuyCredits={() => {
          setQuote(null);
          navigateGroupSurface(subscriptionHref({intent:"credits"}));
        }}
      />
    ) : null,
  };
}
function GroupChatLoadingSkeleton() {
  return <View accessibilityLabel="Loading group conversation" style={styles.loadingScreen}>
    <View style={styles.loadingHeader}>
      <View style={styles.loadingCircle}/>
      <View style={styles.loadingHeaderCopy}>
        <View style={[styles.loadingLine,{width:150}]}/>
        <View style={[styles.loadingLineSmall,{width:105}]}/>
      </View>
    </View>
    <View style={styles.loadingTimeline}>
      <View style={[styles.loadingBubble,{width:"62%"}]}/>
      <View style={[styles.loadingBubble,styles.loadingBubbleUser,{width:"48%"}]}/>
      <View style={[styles.loadingBubble,{width:"70%",height:74}]}/>
    </View>
    <View style={styles.loadingComposer}/>
  </View>;
}

function GroupConversationHistoryFailure({onRetry}:{onRetry:()=>void}) {
  return <View accessibilityLiveRegion="polite" style={styles.timelineFailure}>
    <Text style={styles.timelineFailureTitle}>Messages didn’t load</Text>
    <Text style={styles.timelineFailureBody}>Your group conversation is safe. Try loading its history again.</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Retry loading group conversation messages" onPress={onRetry} style={styles.timelineFailureButton}>
      <Text style={styles.timelineFailureButtonText}>Try again</Text>
    </Pressable>
  </View>;
}

function GroupWelcome({
  participants,
  onPrompt,
}: {
  participants: GroupParticipant[];
  onPrompt: (prompt: string) => void;
}) {
  const names = participants.map((participant) =>
    participant.together_character_instances.together_character_templates.name
      .split(" ")[0]!
  );
  return <View style={styles.groupWelcome}>
    <AvatarStack participants={participants}/>
    <Text style={styles.groupWelcomeTitle}>Everyone is here</Text>
    <Text style={styles.groupWelcomeBody}>Start naturally, call on one companion, or invite the whole group into the moment.</Text>
    <View style={styles.groupWelcomePrompts}>
      {groupWelcomePrompts(names).map((prompt)=><Pressable
        key={prompt}
        accessibilityRole="button"
        accessibilityLabel={`Use prompt: ${prompt}`}
        onPress={()=>onPrompt(prompt)}
        style={({pressed})=>[styles.groupWelcomePrompt,pressed&&styles.pressed]}
      >
        <Text style={styles.groupWelcomePromptText}>{prompt}</Text>
        <ChevronRight size={15} color={colors.rose}/>
      </Pressable>)}
    </View>
  </View>;
}

function GroupRecipientPicker({
  participants,
  selection,
  disabled,
  onSelect,
}: {
  participants: GroupParticipant[];
  selection: GroupRecipientSelection;
  disabled: boolean;
  onSelect: (selection: GroupRecipientSelection) => void;
}) {
  return <View style={styles.recipientWrap}>
    <Text style={styles.recipientLabel}>REPLIES FROM</Text>
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.speakerPicker}
    >
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{selected:selection==="automatic",disabled}}
        accessibilityLabel="Let the group choose who replies"
        disabled={disabled}
        onPress={()=>onSelect("automatic")}
        style={[styles.speakerChip,selection==="automatic"&&styles.speakerChipActive]}
      >
        <Sparkles size={16} color={selection==="automatic"?colors.rose:colors.muted}/>
        <Text style={[styles.speakerChipText,selection==="automatic"&&styles.speakerChipTextActive]}>Automatic</Text>
      </Pressable>
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{selected:selection==="everyone",disabled}}
        accessibilityLabel="Invite everyone to reply"
        disabled={disabled}
        onPress={()=>onSelect("everyone")}
        style={[styles.speakerChip,selection==="everyone"&&styles.speakerChipActive]}
      >
        <UsersRound size={16} color={selection==="everyone"?colors.rose:colors.muted}/>
        <Text style={[styles.speakerChipText,selection==="everyone"&&styles.speakerChipTextActive]}>Everyone</Text>
      </Pressable>
      {participants.map((participant)=>{
        const id=participant.character_instance_id;
        const name=participant.together_character_instances.together_character_templates.name;
        const selected=selection===id;
        return <Pressable
          key={participant.id}
          accessibilityRole="radio"
          accessibilityState={{selected,disabled}}
          accessibilityLabel={`Ask ${name} to reply`}
          disabled={disabled}
          onPress={()=>onSelect(id)}
          style={[styles.speakerChip,selected&&styles.speakerChipActive]}
        >
          <CharacterAvatarForParticipant participant={participant} size={26}/>
          <Text style={[styles.speakerChipText,selected&&styles.speakerChipTextActive]}>{name.split(" ")[0]}</Text>
        </Pressable>;
      })}
    </ScrollView>
  </View>;
}

function mentionedParticipants(
  text: string,
  participants: GroupParticipant[],
): string[] {
  const words = new Set(
    text.normalize("NFKC").toLocaleLowerCase().split(/[^\p{L}\p{N}_-]+/u)
      .filter(Boolean),
  );
  return participants.filter((participant) =>
    words.has(
      participant.together_character_instances.together_character_templates.name
        .split(" ")[0]!.toLocaleLowerCase(),
    )
  ).map((participant) => participant.character_instance_id);
}
function groupCompanionLabel(participants:GroupParticipant[]){
  const names=participants.map((participant)=>participant.together_character_instances.together_character_templates.name.split(" ")[0]).filter(Boolean);
  if(!names.length)return"the group";
  if(names.length===1)return names[0]!;
  if(names.length===2)return`${names[0]} & ${names[1]}`;
  return`${names.slice(0,-1).join(", ")} & ${names[names.length-1]}`;
}
function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const voiceStyles = StyleSheet.create({
  listenRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  listen: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(216,62,234,.38)",
    backgroundColor: "rgba(216,62,234,.14)",
  },
  time: { color: colors.textSecondary, fontSize: 11, fontVariant: ['tabular-nums'] },
  listenText: { color: colors.rose, fontSize: 10, fontWeight: "900" },
});
