import { iosStoreEditorialTextAllowed, iosStoreTextApproved } from '../../../packages/together-domain/src/ios-store-content.ts';
import { iosStoreTextPolicy, requireIosStoreCharacter, requireIosStoreText } from '../_shared/ios-store-safety.ts';
import { chatSpeedEnabled, ChatTimings } from '../_shared/kivelle-chat-latency.ts';
import { collectApprovedReply, recoverRejectedGroupReply } from '../_shared/group-reply-stream.ts';
import { stageContextAuthorization } from '../_shared/kivelle-context-authorization.ts';
import { z } from "zod";
import {
  boundedGroupSocialDelta,
  chatLanguageChangeSubject,
  chatLanguageSafetyBoundary,
  classifyDeterministicTrustConsequence,
  classifyDeterministicTrustRepair,
  classifyGroupSocialEvent,
  collectStandingMemoryTexts,
  compileIntimacyStance,
  containsSecretLikeValue,
  hasExplicitSexualOutputLanguage,
  hasFictionalViolenceLanguage,
  hasSexualDialogueLanguage,
  isDialogueHardBlocked,
  isLocationPlanDismissalCoolingDown,
  LOCATION_PLAN_DISMISSAL_COOLDOWN_MS,
  matchAssistantLocationPlan,
  MESSAGE_CHARACTER_LIMIT,
  normalizeChatLanguage,
  type DialogueContentMode,
  type NormalizedModerationResult,
  extractMemoryCandidates,
  fitGroupVisibleOutput,
  groupTurnBudget,
  resolveGroupPhotoSubjects,
  type GroupSpeakerCandidate,
  type GroupTurnAction,
  type PlannableLocationMention,
  planGroupContinuation,
  planGroupTurn,
} from "../../../packages/together-domain/src/index.ts";
import { parseBody } from "../_shared/body.ts";
import { authenticated, enforceGenerationGuardrails, enforceRateLimit } from "../_shared/context.ts";
import { requireAiDataConsent } from "../_shared/kivelle-ai-consent.ts";
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { messageRewriteSchema, runMessageRewrite } from '../_shared/kivelle-message-rewrite.ts';
import { deriveEmotionalResidue, upsertEmotionalResidue } from '../_shared/kivelle-emotional-residue.ts';
import { activeContinuity } from "../_shared/together-continuity.ts";
import {
  activeGroupParticipants,
  normalizeGroupSettings,
  requireGroupChatAccess,
  requireOwnedGroupConversation,
} from "../_shared/kivelle-group-chat.ts";
import { refineAmbiguousGroupPlan } from "../_shared/kivelle-group-director.ts";
import {
  assertSpeakerPrivateContext,
  buildIsolatedSpeakerContext,
} from "../_shared/kivelle-speaker-context.ts";
import {
  ConfiguredConversationAnalysisProvider,
  ConfiguredDialogueProvider,
  ConfiguredEmbeddingProvider,
  ConfiguredModerationProvider,
  type DialogueRunOptions,
} from "../_shared/together-ai.ts";
import { applyChatTestRoute, resolveChatTestExperiment } from '../_shared/kivelle-chat-model-test.ts';
import { resolveDialogueRouting } from "../_shared/kivelle-ai-routing.ts";
import { assistantMessageRating } from '../_shared/assistant-message-rating.ts';
import { loadAdultRoutingHistory } from '../_shared/kivelle-routing-history.ts';
import {
  conversationAdultMediaAuthorized,
  requestedConversationDialogueContentMode,
} from "../_shared/conversation-content-mode.ts";
import {
  privateAdultTextTelemetry,
  privateDialoguePolicyMetadata,
  resolvePrivateDialoguePolicy,
} from "../_shared/private-adult-text-policy.ts";
import { enforcePhotoSharingEntitlement } from "../_shared/kivelle-subscription.ts";
import { track } from "../_shared/together.ts";
import { createMediaOffer } from "../_shared/together-media-offers.ts";
import { configuredGroupImageRouteAvailable } from "../_shared/together-media-providers.ts";
import { classifyPhotoRequest } from "../_shared/together-media.ts";
import { AppError } from "../_shared/types.ts";
import { waitUntil } from "../_shared/background.ts";
import { declinedGroupPhotoSourceMessageId, latestActionAnchor } from '../_shared/declined-photo-reply.ts';
import { consolidateConversationEpisodes } from "../_shared/kivelle-conversation-episodes.ts";
import { attachAuthoredDepthContext } from "../_shared/kivelle-authored-depth-context.ts";
import {
  activateConversationTurn,
  beginConversationTurn,
  type ConversationTurnLease,
  finishConversationTurn,
  touchConversationTurn,
} from "../_shared/together-dialogue-turns.ts";
import { writeConversationEvent } from "../_shared/together-plans.ts";
import { projectConversationRows } from "../_shared/content-projection.ts";
import { resolveAdultAccess } from "../_shared/web-adult-access.ts";
import {
  assertChatRequestId,
  canonicalizeReconnectRequestId,
  chatRequestFingerprint,
  claimChatUserMessage,
  commitGroupSystemMessage,
  findExistingChatRequest,
  normalizeChatMessage,
} from "../_shared/chat-message-hardening.ts";
import { deriveSafeRelationalSummary } from "../_shared/safe-relational-context.ts";
import {
  applyLifeTransitionToGroupRoster,
  deadCharacterSceneNarration,
  groupParticipantCanSpeak,
  lifeParticipantsFromGroupRoster,
  lifeStatePromptLabel,
  persistCharacterLifeTransition,
} from "../_shared/kivelle-character-life-state.ts";

const normalSchema = z.object({
  streamProtocol: z.literal(2).optional(),
  contextQuoteId:z.string().uuid().optional(),
  contextCostAuthorization:z.string().max(160).optional(),
  contextPreference:z.literal('included').optional(),
  conversationId: z.string().uuid(),
  message: z.string().trim().max(MESSAGE_CHARACTER_LIMIT).default(""),
  attachmentIds: z.array(z.string().uuid()).max(1).refine((ids) => new Set(ids).size === ids.length, "The same attachment cannot be sent twice.").default([]),
  clientRequestId: z.string().uuid(),
  mentionedCharacterInstanceIds: z.array(z.string().uuid()).max(5).refine((ids) => new Set(ids).size === ids.length, "A companion can only be mentioned once.").default([]),
  photoSubjectCharacterInstanceIds: z.array(z.string().uuid()).max(2).refine((ids) => new Set(ids).size === ids.length, "A photo subject can only be selected once.").default([]),
  replyToMessageId: z.string().uuid().optional(),
  manualSpeakerInstanceId: z.string().uuid().optional(),
  broadGroupRequest: z.boolean().default(false),
  letThemTalk: z.boolean().default(false),
  messageAction: z.literal('respond_to_declined_photo').optional(),
  anchorMessageId: z.string().uuid().optional(),
}).refine(
  (value) => value.message.length > 0 || value.attachmentIds.length > 0,
  { message: "Write a message or attach a photo." },
).refine(
  (value) => !value.messageAction || Boolean(value.anchorMessageId && !value.attachmentIds.length &&
    !value.photoSubjectCharacterInstanceIds.length && !value.letThemTalk),
  { message: 'That photo reply is invalid.' },
).refine(
  (value) => Boolean(value.messageAction) === Boolean(value.anchorMessageId),
  { message: 'That photo reply needs its original message.' },
);
const schema=z.union([messageRewriteSchema,normalSchema]);
const dialogue = new ConfiguredDialogueProvider(),
  episodeEmbeddings = new ConfiguredEmbeddingProvider(),
  safeSummaryAnalysis = new ConfiguredConversationAnalysisProvider(),
  moderation = new ConfiguredModerationProvider(),
  encoder = new TextEncoder();

Deno.serve(async (request) => {
  const correlationId = request.headers.get("x-correlation-id") ??
    crypto.randomUUID();
  const timings=new ChatTimings(correlationId);
  let turnLease: ConversationTurnLease | null = null, turnDb: any = null;
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  try {
    const { user, db } = await authenticated(request);
    const adultAccess=await resolveAdultAccess(request,user,db);
    turnDb = db;
    const parsed = await parseBody(request, schema);
    const iosStore = adultAccess.client_surface === 'ios';
    if (iosStore && 'expectedRevision' in parsed) throw new AppError('FORBIDDEN', 'This message action is unavailable.', 403);
    if('expectedRevision'in parsed)return json({data:{message:await runMessageRewrite(db,user.id,adultAccess,parsed,correlationId,async()=>{const fresh=await authenticated(request);return resolveAdultAccess(request,fresh.user,db);})}});
    const input=normalSchema.parse(parsed);
    if (iosStore && (input.attachmentIds.length || input.messageAction || classifyPhotoRequest(input.message).requested)) {
      throw new AppError('FORBIDDEN', 'Photo requests and uploads are unavailable in chat on iOS.', 403);
    }
    await requireAiDataConsent(db,user.id);
    stageContextAuthorization(db,user.id,input);
    let requestId = assertChatRequestId(input.clientRequestId);
    const normalizedMessage = normalizeChatMessage(input.message);
    const continuity = await activeContinuity(db, user.id);
    const subscription = await requireGroupChatAccess(db, user.id);
    const conversation = await requireOwnedGroupConversation(db, {
      userId: user.id,
      continuityId: continuity.id,
      conversationId: input.conversationId,
    });
    const chatLanguage=normalizeChatLanguage(conversation.metadata?.chatPreferences?.chatLanguage);
    const roster = await activeGroupParticipants(db, {
      userId: user.id,
      continuityId: continuity.id,
      conversationId: conversation.id,
    });
    if (roster.length < 2) {
      throw new AppError(
        "CONFLICT",
        "This group needs at least two active companions.",
        409,
      );
    }
    if (iosStore) {
      for (const participant of roster) requireIosStoreCharacter(participant.together_character_instances?.together_character_templates);
    }
    const projectionPolicy=resolvePrivateDialoguePolicy({access:adultAccess,requestedMode:'explicit',conversationMode:'group',participants:roster,safetyAllowed:true});
    const authorizedPrivateAdultText=projectionPolicy.rollout.generationAllowed;
    const rosterIds = new Set(
      roster.map((row) => String(row.character_instance_id)),
    );
    const anchor = String(roster[0]!.character_instance_id);
    if (input.mentionedCharacterInstanceIds.some((id) => !rosterIds.has(id))) {
      throw new AppError(
        "VALIDATION_FAILED",
        "A mentioned companion is no longer in this group.",
        422,
      );
    }
    if (input.photoSubjectCharacterInstanceIds.some((id) => !rosterIds.has(id))) {
      throw new AppError(
        "VALIDATION_FAILED",
        "A selected photo companion is no longer in this group.",
        422,
      );
    }
    if (
      input.manualSpeakerInstanceId &&
      !rosterIds.has(input.manualSpeakerInstanceId)
    ) {
      throw new AppError(
        "VALIDATION_FAILED",
        "That companion is no longer in this group.",
        422,
      );
    }
    const isPhotoDeclineReply=input.messageAction==='respond_to_declined_photo';
    let declinedPhotoText:string|null=null;
    let declinedPhotoOriginalId:string|null=null;
    if(isPhotoDeclineReply){
      const{data:priorPhotoRetry}=await db.from('together_messages').select('id,provider_metadata')
        .eq('user_id',user.id).eq('conversation_id',conversation.id)
        .eq('client_request_id',input.clientRequestId).eq('role','user').maybeSingle();
      const replayingPhotoReply=priorPhotoRetry?.provider_metadata?.messageAction==='respond_to_declined_photo'&&
        priorPhotoRetry.provider_metadata?.anchorMessageId===input.anchorMessageId;
      const{data:latestRows,error:latestError}=await db.from('together_messages')
        .select('id,role,content,delivery_status,provider_metadata,conversation_sequence,created_at')
        .eq('user_id',user.id).eq('conversation_id',conversation.id)
        .order('conversation_sequence',{ascending:false,nullsFirst:false})
        .order('created_at',{ascending:false}).limit(20);
      if(latestError)throw new AppError('INTERNAL_ERROR','That group photo reply could not be checked.',503,true);
      const latestForAction=latestActionAnchor(latestRows??[],true);
      const anchored=latestForAction?.id===input.anchorMessageId?latestForAction:replayingPhotoReply
        ?(await db.from('together_messages').select('id,role,content,delivery_status,provider_metadata')
          .eq('id',input.anchorMessageId).eq('user_id',user.id).eq('conversation_id',conversation.id).maybeSingle()).data
        :null;
      if(!anchored||(!replayingPhotoReply&&latestForAction?.id!==input.anchorMessageId)||anchored.role!=='assistant'||
        anchored.delivery_status!=='complete'||anchored.provider_metadata?.mediaOnly!==true)
        throw new AppError('CONFLICT','That photo is no longer the latest group reply.',409);
      const{data:offer,error:offerError}=await db.from('together_media_offers')
        .select('offer_key,status,source,message_id,character_instance_id').eq('user_id',user.id)
        .eq('continuity_id',continuity.id).eq('conversation_id',conversation.id)
        .eq('message_id',input.anchorMessageId).eq('status','declined').maybeSingle();
      if(offerError)throw new AppError('INTERNAL_ERROR','That group photo could not be checked.',503,true);
      if(!rosterIds.has(String(offer?.character_instance_id??'')))
        throw new AppError('CONFLICT','That photo companion is no longer in the group.',409);
      const originalId=declinedGroupPhotoSourceMessageId(offer,input.anchorMessageId!);
      if(!originalId)throw new AppError('CONFLICT','Decline the group photo before continuing the conversation.',409);
      declinedPhotoOriginalId=originalId;
      const{data:original,error:originalError}=await db.from('together_messages')
        .select('content,role,provider_metadata').eq('id',originalId).eq('user_id',user.id)
        .eq('conversation_id',conversation.id).maybeSingle();
      if(originalError)throw new AppError('INTERNAL_ERROR','Your earlier group message could not be loaded.',503,true);
      if(original?.role!=='user'||original.provider_metadata?.uiHidden===true||!String(original.content??'').trim())
        throw new AppError('CONFLICT','Your earlier group message is no longer available.',409);
      declinedPhotoText=String(original.content);
    }
    const messageText = declinedPhotoText ?? (normalizedMessage || "[Photo]");
    const persistedContent=isPhotoDeclineReply?'[Photo declined]':messageText;
    const requestFingerprint = await chatRequestFingerprint({
      conversationId: conversation.id,
      message: isPhotoDeclineReply?messageText:normalizedMessage,
      attachmentIds: [...input.attachmentIds].sort(),
      mentionedCharacterInstanceIds: [...input.mentionedCharacterInstanceIds].sort(),
      photoSubjectCharacterInstanceIds: [...input.photoSubjectCharacterInstanceIds].sort(),
      replyToMessageId: input.replyToMessageId ?? null,
      manualSpeakerInstanceId: input.manualSpeakerInstanceId ?? null,
      broadGroupRequest: input.broadGroupRequest,
      letThemTalk: input.letThemTalk,
      messageAction:input.messageAction??null,
      anchorMessageId:input.anchorMessageId??null,
    });
    requestId=await canonicalizeReconnectRequestId(db,{
      userId:user.id,
      conversationId:conversation.id,
      fingerprint:requestFingerprint,
      requestId,
    });
    const existingUserMessage = await findExistingChatRequest(db, {
      userId: user.id,
      conversationId: conversation.id,
      requestId,
      fingerprint: requestFingerprint,
      expectedContent: persistedContent,
      characterInstanceId: anchor,
    });
    if (existingUserMessage) {
      const { data: existingTurn } = await db.from("together_dialogue_turns")
        .select("*").eq("source_message_id", existingUserMessage.id).maybeSingle();
      const { data: existingMessages } = existingTurn
        ? await db.from("together_messages").select("*").eq("user_id",user.id).eq(
          "dialogue_turn_id",
          existingTurn.id,
        ).order("conversation_sequence")
        : ({ data: [] } as any);
      if ((existingMessages?.length ?? 0) > 0 || existingTurn?.state === "completed" || existingTurn?.state === "yielded") {
        if (existingTurn?.state !== "planning" && existingTurn?.state !== "generating") {
          return completedReplay(correlationId, existingTurn, existingMessages ?? [],{authorizedWebAdult:adultAccess.authorized_web_adult,authorizedPrivateAdultText,iosStore});
        }
      }
      if (existingTurn?.state === "planning" || existingTurn?.state === "generating") {
        const replay = await waitForCompletedGroupTurn(db,user.id,existingTurn.id);
        if(replay)return completedReplay(correlationId,replay.turn,replay.messages,{authorizedWebAdult:adultAccess.authorized_web_adult,authorizedPrivateAdultText,iosStore});
        throw new AppError("PROVIDER_TIMEOUT","The group is still finishing that reply. Reconnect in a moment.",503,true);
      }
    }
    let attachments: Record<string, any>[] = [];
    if (input.attachmentIds.length) {
      await enforcePhotoSharingEntitlement(db, user.id);
      let attachmentQuery = db.from("together_conversation_attachments").select("*").in("id", input.attachmentIds)
        .eq("user_id", user.id).eq("continuity_id", continuity.id).eq("conversation_id", conversation.id)
        .eq("kind", "image").eq("upload_status", "uploaded").eq("analysis_status", "ready");
      attachmentQuery = existingUserMessage
        ? attachmentQuery.eq("message_id", existingUserMessage.id)
        : attachmentQuery.is("message_id", null);
      const attachmentResult = await attachmentQuery;
      attachments = attachmentResult.data ?? [];
      if (attachmentResult.error || attachments.length !== input.attachmentIds.length) {
        throw new AppError("VALIDATION_FAILED", "One of those photos is no longer available to send.", 422);
      }
    }
    if (!existingUserMessage) await enforceGenerationGuardrails(db,user.id,isPhotoDeclineReply?'provider_cost_only':"dialogue");
    turnLease = await beginConversationTurn(db, {
      userId: user.id,
      continuityId: continuity.id,
      conversationId: conversation.id,
      requestId,
      kind: "group",
      streamV2: input.streamProtocol===2&&chatSpeedEnabled("STREAM_V2"),
      supersedeGenerating: true,
      leaseSeconds: 240,
    });
    if (!turnLease.acquired) {
      throw new AppError(
        "CONFLICT",
        turnLease.requestId === requestId
          ? "That group turn is still finishing."
          : "The group is preparing another message. Try again in a moment.",
        409,
        true,
      );
    }
    if (existingUserMessage) {
      await enforceRateLimit(db, user.id, "together_dialogue_retry", 12, 3600);
    }
    if (turnLease.interruptedCount) {
      await track(db, user.id, "group_turn_interrupted", {
        conversationId: conversation.id,
        interruptedTurnCount: turnLease.interruptedCount,
      });
    }
    // Classify the canonical user message once, before persistence. This makes
    // its visibility policy independent from surface-forgeable client hints
    // and avoids storing an obfuscated adult request as an app-safe message.
    const{data:groupProfile}=await db.from('together_profiles').select('age_verified_at,content_preferences').eq('user_id',user.id).maybeSingle();
    const storedRequestedMode=requestedConversationDialogueContentMode(groupProfile,conversation);
    const inputSafety=await moderation.check(messageText,{
      db,userId:user.id,continuityId:continuity.id,conversationId:conversation.id,
      characterInstanceId:anchor,subscriptionTier:subscription.tier,
      contentMode:storedRequestedMode,correlationId,
      metadata:{direction:'input',groupChat:true},
    });
    if (iosStore) {
      if (!iosStoreEditorialTextAllowed(messageText)) throw new AppError('PROVIDER_CONTENT_BLOCKED', 'That message could not be sent. Try rephrasing it.', 422);
      requireIosStoreText(inputSafety);
    }
    const groupDialoguePolicy=resolvePrivateDialoguePolicy({access:adultAccess,requestedMode:storedRequestedMode,conversationMode:'group',participants:roster,safetyAllowed:!isDialogueHardBlocked({message:messageText,moderation:inputSafety})});
    const groupAdultAuthorized=groupDialoguePolicy.rollout.generationAllowed;
    if(storedRequestedMode==='explicit')await track(db,user.id,'private_adult_text_policy_decision',privateAdultTextTelemetry({policy:groupDialoguePolicy,access:adultAccess,conversationMode:'group'}));
    const adultAttachment=attachments.some((attachment)=>attachment.content_rating==='explicit'||attachment.visibility_scope==='web_adult');
    const routingHistory=await loadAdultRoutingHistory(db,user.id,conversation.id,existingUserMessage?Number(existingUserMessage.conversation_sequence):undefined);
    const groupRoutingEvidence=resolveDialogueRouting({message:messageText,requestedMode:groupDialoguePolicy.effectiveMode,ageVerified:adultAccess.adult_eligible,adultAuthorized:groupAdultAuthorized,characterAge:groupDialoguePolicy.allParticipantsAdults?18:null,adultAttachment,moderation:inputSafety,photoRequest:classifyPhotoRequest(messageText).requested,clientSurface:adultAccess.client_surface}).adultRouting;
    const restrictedUserMessage=groupAdultAuthorized&&(
      adultAttachment||
      hasSexualDialogueLanguage(messageText)||hasFictionalViolenceLanguage(messageText)||inputSafety.categories.some((category)=>/(?:sexual|adult|explicit|violence)/i.test(category))
    );
    let replyTargetId: string | undefined;
    if (input.replyToMessageId) {
      const { data: reply } = await db.from("together_messages").select(
        "speaker_character_instance_id,character_instance_id",
      ).eq("id", input.replyToMessageId).eq("conversation_id", conversation.id)
        .maybeSingle();
      if (!reply) {
        throw new AppError(
          "NOT_FOUND",
          "That replied-to message is unavailable.",
          404,
        );
      }
      replyTargetId = String(
        reply.speaker_character_instance_id ?? reply.character_instance_id ??
          "",
      ) || undefined;
      if (replyTargetId && !rosterIds.has(replyTargetId)) {
        replyTargetId = undefined;
      }
    }
    const userClaim = existingUserMessage
      ? { message: existingUserMessage, created: false }
      : await claimChatUserMessage(db, {
        userId: user.id,
        continuityId: continuity.id,
        conversationId: conversation.id,
        characterInstanceId: anchor,
        content: persistedContent,
        requestId,
        attachmentIds: input.attachmentIds,
        replyToMessageId: input.replyToMessageId,
        mentionedCharacterInstanceIds: input.mentionedCharacterInstanceIds,
        providerMetadata: {
          source: "group_chat",
          chatLanguage,
          ...(input.letThemTalk?{uiHidden:true,messageAction:'let_them_talk'}:{}),
          ...(isPhotoDeclineReply?{uiHidden:true,messageAction:input.messageAction,anchorMessageId:input.anchorMessageId,photoDeclineSourceMessageId:declinedPhotoOriginalId}:{}),
          mentions: input.mentionedCharacterInstanceIds,
          replyToMessageId: input.replyToMessageId ?? null,
          manualSpeakerInstanceId: input.manualSpeakerInstanceId ?? null,
          broadGroupRequest: input.broadGroupRequest,
          requestFingerprint,
          requestAttachmentIds: [...input.attachmentIds].sort(),
          adultRouting: groupRoutingEvidence,
          ...(iosStore ? iosStoreTextPolicy : restrictedUserMessage ? adultMessagePolicy() : safeMessagePolicy('safe')),
          ...privateDialoguePolicyMetadata({policy:groupDialoguePolicy,access:adultAccess,conversationMode:'group'}),
        },
      });
    const userMessage = userClaim.message;
    const lifeTransition = isPhotoDeclineReply?null:await persistCharacterLifeTransition({
      db,
      userId: user.id,
      continuityId: continuity.id,
      sourceMessageId: String(userMessage.id),
      message: messageText,
      participants: lifeParticipantsFromGroupRoster(roster),
      directedCharacterInstanceIds: [
        ...input.mentionedCharacterInstanceIds,
        ...(input.manualSpeakerInstanceId ? [input.manualSpeakerInstanceId] : []),
        ...(replyTargetId ? [replyTargetId] : []),
      ],
      conversationId: conversation.id,
    });
    applyLifeTransitionToGroupRoster(roster, lifeTransition);
    if (lifeTransition) {
      await track(db, user.id, "character_life_state_changed", {
        characterInstanceId: lifeTransition.characterInstanceId,
        conversationId: conversation.id,
        from: lifeTransition.from,
        to: lifeTransition.to,
        transitionKind: lifeTransition.kind,
        groupChat: true,
      });
    }
    if (userClaim.created && attachments.length) {
      await track(db, user.id, "user_photo_sent", {
        attachmentCount: attachments.length,
        groupChat: true,
      });
    }
    const [recent, signals] = await Promise.all([
      db.from("together_messages").select(
        "speaker_character_instance_id,character_instance_id",
      ).eq("conversation_id", conversation.id).eq("role", "assistant").order(
        "conversation_sequence",
        { ascending: false },
      ).limit(12),
      loadGroupDirectorSignals(db, user.id, continuity.id, roster),
    ]);
    const recentIds = (recent.data ?? []).map((row: any) =>
      String(row.speaker_character_instance_id ?? row.character_instance_id)
    );
    const candidates = groupCandidates(roster, recentIds, messageText, signals);
    const settings = normalizeGroupSettings(conversation.metadata);
    const photoIntent = classifyPhotoRequest(isPhotoDeclineReply?'':messageText),
      requestedPhotoSpeaker = input.photoSubjectCharacterInstanceIds[0] ??
        input.manualSpeakerInstanceId,
      basePlan = planGroupTurn({
        message: messageText,
        candidates,
        mentionedCharacterInstanceIds: input.mentionedCharacterInstanceIds,
        replyToCharacterInstanceId: replyTargetId,
        manualSpeakerInstanceId: requestedPhotoSpeaker,
        broadGroupRequest: input.broadGroupRequest,
        energy: settings.energy,
        letThemTalk: input.letThemTalk,
      });
    const directedResult = await refineAmbiguousGroupPlan({
      plan: basePlan,
      message: messageText,
      candidates,
      usageScope: {
        db,
        userId: user.id,
        continuityId: continuity.id,
        conversationId: conversation.id,
        subscriptionTier: subscription.tier,
        correlationId,
        metadata: { groupChat: true },
      },
    });
    const aggregateBudget=groupTurnBudget(input.letThemTalk);
    const directed={
      ...directedResult,
      plan:{
        ...directedResult.plan,
        actions:directedResult.plan.actions.slice(0,aggregateBudget.maxReplies),
        continuationBudget:Math.min(directedResult.plan.continuationBudget,aggregateBudget.maxReplies-1),
      },
    };
    if (input.photoSubjectCharacterInstanceIds.length && !photoIntent.requested) {
      throw new AppError(
        "VALIDATION_FAILED",
        "Describe the photo you want the group to send.",
        422,
      );
    }
    const photoSubjects = photoIntent.requested && directed.plan.actions[0]
      ? resolveGroupPhotoSubjects({
        text: messageText,
        participants: roster.map((row: any) => ({
          characterInstanceId: String(row.character_instance_id),
          name: String(
            row.together_character_instances?.together_character_templates
              ?.name ?? "Companion",
          ),
        })),
        mentionedCharacterInstanceIds: input.mentionedCharacterInstanceIds,
        explicitSubjectCharacterInstanceIds:
          input.photoSubjectCharacterInstanceIds,
        fallbackSpeakerCharacterInstanceId:
          directed.plan.actions[0].characterInstanceId,
        maxSubjects: 2,
      })
      : null;
    if (photoSubjects && !photoSubjects.ok) {
      throw new AppError("VALIDATION_FAILED", photoSubjects.message, 422);
    }
    const plan = isPhotoDeclineReply && directed.plan.actions[0]
      ? {...directed.plan,actions:[{...directed.plan.actions[0],type:'message' as const,intent:'answer_user',reasonCodes:[...directed.plan.actions[0].reasonCodes,'photo_declined_text_reply']}],continuationBudget:0}
      : photoIntent.requested && photoSubjects?.ok &&
        directed.plan.actions[0]
      ? {
        ...directed.plan,
        actions: [{
          ...directed.plan.actions[0],
          type: "message" as const,
          intent: "media_offer",
          reasonCodes: [
            ...directed.plan.actions[0].reasonCodes,
            photoSubjects.subjectCharacterInstanceIds.length > 1
              ? "group_photo_media_offer"
              : "single_subject_media_offer",
          ],
        }],
        continuationBudget: 0,
      }
      : directed.plan;
    const turn = await activateConversationTurn(db, turnLease, {
      sourceMessageId: String(userMessage.id),
      plannedActions: plan.actions,
      metadata: {
        energy: settings.energy,
        responseMode: settings.responseMode,
        broadGroupRequest: input.broadGroupRequest,
        letThemTalk: input.letThemTalk,
        reasonCodes: plan.reasonCodes,
        aggregateBudget,
      },
      leaseSeconds: 240,
    });
    await track(db, user.id, "group_message_sent", {
      conversationId: conversation.id,
      participantCount: roster.length,
      mode: settings.responseMode,
      energy: settings.energy,
    });
    await track(db, user.id, "group_director_planned", {
      conversationId: conversation.id,
      participantCount: roster.length,
      mode: settings.responseMode,
      energy: settings.energy,
      replyCount: plan.actions.filter((action) =>
        action.type === "message"
      ).length,
      reactionCount: plan.actions.filter((action) =>
        action.type === "reaction"
      ).length,
      directorUsed: plan.directorUsed,
      reasonCode: plan.reasonCodes[0],
    });
    if (input.manualSpeakerInstanceId) {
      await track(db, user.id, "group_manual_speaker_selected", {
        conversationId: conversation.id,
        characterInstanceId: input.manualSpeakerInstanceId,
      });
    }
    if (input.letThemTalk) {
      await track(db, user.id, "group_let_them_talk_started", {
        conversationId: conversation.id,
        participantCount: roster.length,
        energy: settings.energy,
      });
    }
    timings.mark("preflightMs");
    const veniceExperiment = await resolveChatTestExperiment(db, user.id, conversation);
    return groupStream({
      veniceExperiment,
      routingHistory,
      timings,
      db,
      userId: user.id,
      continuityId: continuity.id,
      conversation,
      roster,
      input,
      userMessage,
      sourceMessageText:messageText,
      photoDeclineReply:isPhotoDeclineReply,
      turn,
      turnLease,
      plan,
      photoIntent,
      photoSubjectCharacterInstanceIds: photoSubjects?.ok
        ? photoSubjects.subjectCharacterInstanceIds
        : [],
      settings,
      subscription,
      inputSafety,
      adultAttachment,
      adultAccess,
      storedRequestedMode,
      correlationId,
    });
  } catch (error) {
    if (turnLease?.acquired && turnDb) {
      await finishConversationTurn(turnDb, turnLease, "failed", {
        errorCode: error instanceof AppError ? error.code : "INTERNAL_ERROR",
      });
    }
    return errorResponse(error, correlationId);
  }
});

function groupStream(input: any): Response {
  const iosStore=input.adultAccess.client_surface === 'ios';
  const progressive=!iosStore&&input.input.streamProtocol===2&&chatSpeedEnabled("STREAM_V2");
  const timings:ChatTimings=input.timings;
  const turnAbort=new AbortController();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (data: Record<string, unknown>) => {
        if (!open) return;
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          open = false;
        }
      };
      let checkingTurn=false;
      const heartbeat = setInterval(() => {
        emit({ type: "heartbeat" });
        if(progressive&&!checkingTurn&&!turnAbort.signal.aborted){
          checkingTurn=true;
          void touchConversationTurn(input.db,input.turnLease,240).then((active)=>{if(!active)turnAbort.abort();}).catch(()=>turnAbort.abort()).finally(()=>{checkingTurn=false;});
        }
      }, 4000);
      const turnStartedAt = Date.now();
      let firstActivityAt: number | null = null;
      let replyCount = 0;
      let reactionCount = 0;
      const aggregateBudget=groupTurnBudget(Boolean(input.input.letThemTalk));
      let visibleOutputCharacters=0;
      let providerOperations=1+(input.plan.directorUsed?1:0);
      const generationProfiles:Array<Record<string,unknown>>=[];
      let restrictedTurn=input.userMessage.content_rating==='explicit';
      const speakerCounts = new Map<string, number>();
      const markActivity = (speakerId?: string) => {
        firstActivityAt ??= Date.now();
        if (speakerId) speakerCounts.set(speakerId, (speakerCounts.get(speakerId) ?? 0) + 1);
      };
      const cancelTurn = async (reason: string) => {
        await track(input.db, input.userId, "group_turn_cancelled", {
          conversationId: input.conversation.id,
          reason,
          latencyMs: Date.now() - turnStartedAt,
          firstActivityMs: firstActivityAt ? firstActivityAt - turnStartedAt : null,
          replyCount,
          reactionCount,
        });
        emit({ type: "turn_cancelled", turnId: input.turn.id });
      };
      // The user's message and turn are already durable by this point. Keep
      // generation alive if the client drops the response before a reply.
      let releaseBackground!: () => void;
      waitUntil(new Promise<void>((resolve) => { releaseBackground = resolve; }));
      try {
        emit({
          type: "turn_started",
          turnId: input.turn.id,
          sourceMessage: input.userMessage,
          actions: input.plan.actions.length,
        });
        let lastMessage = input.userMessage,
          latestSpeakerId = "",
          continuationIndex = 0;
        const actualActions: GroupTurnAction[] = [];
        const usedInitialActionIds = new Set<string>();
        let action: GroupTurnAction | null =
          (input.plan.actions as GroupTurnAction[])[0] ?? null;
        if (!action) {
          const deadParticipants = input.roster.filter((row: any) =>
            !groupParticipantCanSpeak(row)
          );
          if (deadParticipants.length === input.roster.length && deadParticipants.length) {
            const first = deadParticipants[0]?.together_character_instances ?? {};
            const names: string[] = deadParticipants.map((row: any) =>
              String(row.together_character_instances?.together_character_templates?.name ?? "Companion")
            );
            const narration = names.length === 1
              ? deadCharacterSceneNarration({
                name: names[0]!,
                summary: first.life_state_summary,
              })
              : names.map((name) => deadCharacterSceneNarration({ name })).join(" ");
            const committed = await commitGroupSystemMessage(input.db, {
              turnId: input.turn.id,
              version: Number(input.turn.version),
              anchorCharacterInstanceId: String(input.roster[0].character_instance_id),
              content: narration,
              responseKey: `dead-roster:${input.turn.id}`,
              providerMetadata: {
                provider: "kivelle-continuity",
                eventType: "dead_group_silence",
                lifeState: "dead",
                ...safeMessagePolicy("safe"),
              },
            });
            firstActivityAt ??= Date.now();
            emit({ type: "message_completed", message: committed.message });
            const finished = await finishConversationTurn(input.db, input.turnLease, "completed");
            if (!finished) {
              await cancelTurn("completion_rejected");
              return;
            }
            await track(input.db, input.userId, "dead_character_dialogue_suppressed", {
              conversationId: input.conversation.id,
              characterCount: deadParticipants.length,
              groupChat: true,
            });
            emit({ type: "turn_completed", turnId: input.turn.id });
            return;
          }
        }
        while (action) {
          if(replyCount>=aggregateBudget.maxReplies||providerOperations>=aggregateBudget.maxProviderOperations)break;
          if (!await touchConversationTurn(input.db, input.turnLease, 240)) {
            await cancelTurn("lease_lost");
            return;
          }
          const { data: liveTurn } = await input.db.from(
            "together_dialogue_turns",
          ).select("state,version").eq("id", input.turn.id).maybeSingle();
          if (
            liveTurn?.state !== "generating" ||
            Number(liveTurn.version) !== Number(input.turn.version)
          ) {
            await cancelTurn("state_changed");
            return;
          }
          const liveRoster = await activeGroupParticipants(input.db, {
            userId: input.userId,
            continuityId: input.continuityId,
            conversationId: input.conversation.id,
          });
          const liveDialoguePolicy=resolvePrivateDialoguePolicy({
            access:input.adultAccess,
            requestedMode:input.storedRequestedMode,
            conversationMode:'group',
            participants:liveRoster,
            safetyAllowed:!isDialogueHardBlocked({message:input.sourceMessageText,moderation:input.inputSafety}),
          });
          const participant = liveRoster.find((row: any) =>
            String(row.character_instance_id) === action!.characterInstanceId
          );
          if (!participant || !groupParticipantCanSpeak(participant)) {
            await cancelTurn("speaker_unavailable");
            return;
          }
          const instance = participant.together_character_instances ?? {},
            template = instance.together_character_templates ?? {};
          const speakerName = String(template.name ?? "Companion");
          usedInitialActionIds.add(action.id);
          actualActions.push(action);
          if (action.type === "reaction") {
            const { data: reactionId } = await input.db.rpc(
              "kivelle_commit_group_reaction",
              {
                p_turn_id: input.turn.id,
                p_version: input.turn.version,
                p_speaker_character_instance_id: action.characterInstanceId,
                p_message_id: lastMessage.id,
                p_reaction: action.reaction ?? "👀",
                p_metadata: { reasonCodes: action.reasonCodes },
              },
            );
            if (!reactionId) {
              await cancelTurn("reaction_commit_rejected");
              return;
            }
            const { data: reaction } = await input.db.from(
              "together_message_reactions",
            ).select("*").eq("id", reactionId).single();
            reactionCount += 1;
            markActivity(action.characterInstanceId);
            emit({ type: "reaction_added", reaction });
            await track(input.db, input.userId, "group_character_reacted", {
              conversationId: input.conversation.id,
              characterInstanceId: action.characterInstanceId,
              reasonCode: action.reasonCodes[0],
            });
            break;
          }
          if (action.intent !== "media_offer") {
            firstActivityAt ??= Date.now();
            emit({
              type: "speaker_typing",
              characterInstanceId: action.characterInstanceId,
              speakerName,
            });
            emit({
              type: "message_started",
              characterInstanceId: action.characterInstanceId,
              speakerName,
            });
          }
          const selected = await buildIsolatedSpeakerContext({
            db: input.db,
            userId: input.userId,
            continuityId: input.continuityId,
            conversation: input.conversation,
            speakerCharacterInstanceId: action.characterInstanceId,
            userMessage: input.sourceMessageText,
            attachments: input.userMessage.together_conversation_attachments ??
              [],
            correlationId: input.correlationId,
            authorizedWebAdult:input.adultAccess.authorized_web_adult,
            authorizedPrivateAdultText:liveDialoguePolicy.rollout.generationAllowed,
            clientSurface:input.adultAccess.client_surface,
          });
          const context: any = selected.context;
          if(input.photoDeclineReply)context.photoDeclineReply=true;
          assertSpeakerPrivateContext(context, action.characterInstanceId);
          context.sceneSpeakerDirective = {
            characterInstanceId: action.characterInstanceId,
            name: speakerName,
          };
          context.groupContext = {
            conversationId: input.conversation.id,
            title: input.conversation.title,
            participants: liveRoster.map((row: any) => ({
              characterInstanceId: String(row.character_instance_id),
              name: String(
                row.together_character_instances?.together_character_templates
                  ?.name ?? "Companion",
              ),
              lifeState: String(row.together_character_instances?.life_state ?? "alive"),
              lifeStateLabel: lifeStatePromptLabel(row.together_character_instances ?? {}),
              lifeStateSummary: row.together_character_instances?.life_state_summary ?? null,
            })),
            energy: input.settings.energy,
            action,
          };
          const activeGroupPlan = context.currentScene.activePlan;
          const groupIsTogether = Boolean(
            activeGroupPlan &&
            activeGroupPlan.sourceConversationId === input.conversation.id &&
            activeGroupPlan.status === "active" &&
            !activeGroupPlan.planAwaitingUser &&
            activeGroupPlan.participantInstanceIds?.includes(
              action.characterInstanceId,
            ),
          );
          context.currentScene = {
            ...context.currentScene,
            interactionMode: groupIsTogether ? "co_present" : "remote",
            entryReason: groupIsTogether ? "shared_plan" : "direct_chat",
            sceneBehavior: {
              acknowledgeArrival: false,
              activityAwareness: groupIsTogether,
              departurePressure: groupIsTogether
                ? context.currentScene.sceneBehavior.departurePressure
                : false,
            },
          };
          const requestedMode = liveDialoguePolicy.effectiveMode as DialogueContentMode;
          const canonicalUserText = input.sourceMessageText;
          const inputSafety=input.inputSafety;
          const routeInput = {
            message: canonicalUserText,
            routingHistory: input.routingHistory,
            recentTurns: (context.recent ?? []).slice(-8).map((row: any) => ({
              role: row.role,
              content: row.content,
            })),
            requestedMode,
            ageVerified: input.adultAccess.adult_eligible,
            adultAuthorized:liveDialoguePolicy.rollout.generationAllowed,
            characterAge: Number(context.character?.age ?? 0) || null,
            relationshipAllowsExplicit:
              context.relationship?.romance_enabled !== false &&
              context.relationship?.romance_path_status !== "friends_only",
            photoRequest: action.intent === "media_offer",
            adultAttachment: input.adultAttachment === true,
            clientSurface: input.adultAccess.client_surface,
            moderation: inputSafety,
          };
          let route = iosStore ? resolveDialogueRouting(routeInput) : await applyChatTestRoute(input.db,input.userId,input.conversation,resolveDialogueRouting(routeInput),input.veniceExperiment);
          if (route.hardBlocked) {
            const boundary = chatLanguageSafetyBoundary(speakerName,context.chatLanguage,canonicalUserText);
            const committed = await commitMessage(input, action, boundary, {
              provider: "deterministic",
              model: "kivelle-boundary",
              routeReason: route.reason,
              contentMode: route.resolvedMode,
              speakerName,
              speakerSlug: template.slug,
              directorReasonCodes: action.reasonCodes,
              chatLanguage:normalizeChatLanguage(context.chatLanguage),
              ...safeMessagePolicy('safe'),
            });
            const saved=committed?.message;
            if (!saved) {
              await cancelTurn("boundary_commit_rejected");
              return;
            }
            lastMessage = saved;
            replyCount += 1;
            markActivity(action.characterInstanceId);
            emit({ type: "message_completed", message: saved });
            break;
          }
          if (action.intent === "media_offer") {
            const firstName = speakerName.trim().split(/\s+/)[0] || speakerName;
            const photoSubjectIds = input.photoSubjectCharacterInstanceIds
              .length
              ? input.photoSubjectCharacterInstanceIds
              : [action.characterInstanceId];
            if (photoSubjectIds.length > 1 &&
              !configuredGroupImageRouteAvailable(input.photoIntent.requestedContentLevel ?? "standard")) {
              throw new AppError(
                "PROVIDER_UNAVAILABLE",
                "This level of two-person photo needs a different image provider. No credits were used.",
                503,
                false,
              );
            }
            const committed = await commitMessage(input, action, "[Photo]", {
              provider: "kivelle-media",
              mediaOnly: true,
              speakerName,
              speakerSlug: template.slug,
              directorReasonCodes: action.reasonCodes,
              groupEnergy: input.settings.energy,
              chatLanguage:normalizeChatLanguage(context.chatLanguage),
              ...safeMessagePolicy('safe'),
            });
            const saved=committed?.message;
            if (!saved) {
              await cancelTurn("media_commit_rejected");
              return;
            }
            const offer = await createMediaOffer(input.db, {
              userId: input.userId,
              characterInstanceId: photoSubjectIds[0],
              subjectCharacterInstanceIds: photoSubjectIds,
              source: "user_request",
              conversationId: input.conversation.id,
              messageId: String(saved.id),
              offerKey: `group_request:${
                String(input.userMessage.id)
              }:${photoSubjectIds.join(":")}`,
              title: "Picture request",
              companionMessage: photoSubjectIds.length > 1
                ? `${firstName} wants to send you a picture of them together`
                : `${firstName} wants to send you a picture`,
              contentLevel: input.photoIntent.requestedContentLevel ??
                "standard",
              shotType: input.photoIntent.shotPreference ?? "selfie",
              previewMetadata: {
                clientRequestId:input.input.clientRequestId,
                requestText: canonicalUserText.slice(0, 400),
                groupChat: true,
                senderCharacterInstanceId: action.characterInstanceId,
                subjectCharacterInstanceIds: photoSubjectIds,
              },
              adultPipelineAuthorized: conversationAdultMediaAuthorized(
                input.storedRequestedMode,
                input.adultAccess.authorized_web_adult,
                input.photoIntent.requestedContentLevel,
              ),
            });
            if (!offer) {
              throw new AppError(
                "CONFLICT",
                "Photo generation is turned off in your media settings.",
                409,
              );
            }
            lastMessage = saved;
            latestSpeakerId = action.characterInstanceId;
            replyCount += 1;
            markActivity(action.characterInstanceId);
            emit({ type: "message_completed", message: saved });
            emit({ type: "media_offer_created", offer });
            if(committed.created)await track(input.db, input.userId, "group_character_spoke", {
              conversationId: input.conversation.id,
              characterInstanceId: action.characterInstanceId,
              reasonCode: photoSubjectIds.length > 1
                ? "group_photo_media_offer"
                : "single_subject_media_offer",
              subjectCount: photoSubjectIds.length,
            });
            break;
          }
          context.contentMode = route.resolvedMode;
          context.dialogueRouting = {
            provider: route.provider,
            reason: route.reason,
            classification: route.classification,
            requestedMode: route.requestedMode,
            contentMode: route.resolvedMode,
            explicit: route.explicit,
          };
          context.intimacyStance = compileIntimacyStance({
            message: canonicalUserText,
            recentTurns: context.recent ?? [],
            relationship: { ...context.relationship, spiceLevel: context.character?.spice_level, personality: context.character?.personality_config },
            personality: context.character?.personality_config,
            interactionMode: String(context.currentScene?.interactionMode ?? "remote"),
            availability: String(context.currentScene?.interruptibility ?? context.currentScene?.availability ?? "open"),
            requestedMode,
            standingMemories: collectStandingMemoryTexts(context),
          });
          await attachAuthoredDepthContext({
            db: input.db,
            userId: input.userId,
            continuityId: input.continuityId,
            conversationId: input.conversation.id,
            characterInstanceId: action.characterInstanceId,
            characterVersionId: String(selected.instance.character_version_id ?? ""),
            context,
          });
          const usageScope = {
            db: input.db,
            userId: input.userId,
            continuityId: input.continuityId,
            conversationId: input.conversation.id,
            characterInstanceId: action.characterInstanceId,
            subscriptionTier: input.subscription.tier,
            routeReason: route.reason,
            contentMode: route.resolvedMode,
            correlationId: input.correlationId,
            metadata: { groupChat: true, turnId: input.turn.id },
          };
          const options: DialogueRunOptions = {
            ...(progressive||route.provider==='venice'||route.provider==='wavespeed'?{signal:turnAbort.signal}:{}),
            route,
            usageScope,
            generationContext:{mode:'group',speakerRole:replyCount===0?'primary':'secondary',activeSpeakerCount:Math.max(1,input.plan.actions.length)},
            operation: route.provider === "xai"
              ? "group_dialogue_xai"
              : "group_dialogue",
          };
          providerOperations+=1;
          const generated = progressive
            ? await collectApprovedReply({
                events:dialogue.stream(context,options),signal:turnAbort.signal,
                approve:async(text)=>{
                  providerOperations+=1;
                  if(providerOperations>aggregateBudget.maxProviderOperations)return false;
                  if(!route.explicit&&hasExplicitSexualOutputLanguage(text))return false;
                  return (await moderation.check(text,{...usageScope,metadata:{direction:'output_segment',groupChat:true}})).allowed;
                },
                onDelta:(text,sequence)=>{
                  timings.markOnce('firstReadableMs');
                  emit({type:'message_delta',turnId:input.turn.id,replyKey:`group:${input.turn.id}:${action!.id}`,characterInstanceId:action!.characterInstanceId,speakerName,text,sequence});
                },
              })
            : await dialogue.generate(context, options);
          if (!generated.text.trim()) break;
          const outputSafety = 'approved' in generated
            ? {allowed:generated.approved}
            : (providerOperations+=1,providerOperations>aggregateBudget.maxProviderOperations
              ?{allowed:false}
              :await moderation.check(generated.text,{...usageScope,metadata:{direction:'output',groupChat:true}}));
          const initialApproved=outputSafety.allowed===true&&(!iosStore || ('categoryScores' in outputSafety && iosStoreEditorialTextAllowed(generated.text) && iosStoreTextApproved(outputSafety)))&&!containsSecretLikeValue(generated.text)&&(route.explicit||!hasExplicitSexualOutputLanguage(generated.text));
          const recovered=await recoverRejectedGroupReply({
            reply:generated,
            approved:initialApproved,
            canRetry:route.explicit&&providerOperations+2<=aggregateBudget.maxProviderOperations,
            generate:async()=>{
              providerOperations+=1;
              const repairContext={...context,dialogueRouting:{...context.dialogueRouting,responseRepair:'group_output_safety'}};
              return dialogue.generate(repairContext,{...options,operation:'group_dialogue_safety_repair'});
            },
            approve:async(text)=>{
              providerOperations+=1;
              if(providerOperations>aggregateBudget.maxProviderOperations||containsSecretLikeValue(text))return false;
              return (await moderation.check(text,{...usageScope,metadata:{direction:'output_repair',groupChat:true}})).allowed;
            },
          });
          const finalReply=recovered.reply;
          generationProfiles.push({speakerRole:finalReply.metadata.speakerRole??(replyCount===0?'primary':'secondary'),requestedReasoning:finalReply.metadata.requestedReasoning??'auto',effectiveReasoning:finalReply.metadata.effectiveReasoning??'none',chatDynamism:finalReply.metadata.chatDynamism??50,reasoningReasonCodes:finalReply.metadata.reasoningReasonCodes??[],profileVersion:finalReply.metadata.chatGenerationProfileVersion??finalReply.metadata.generationProfileVersion??'legacy'});
          const rawText = recovered.approved
            ? finalReply.text
            : iosStore ? 'Let’s talk about something else.' : chatLanguageChangeSubject(context.chatLanguage,canonicalUserText);
          const text=fitGroupVisibleOutput(rawText,aggregateBudget.maxVisibleOutputCharacters-visibleOutputCharacters);
          if(!text)break;
          visibleOutputCharacters+=text.length;
          let carryoverOutputSafety:NormalizedModerationResult|undefined;
          if(recovered.approved&&route.reason==='adult_context_carryover'&&providerOperations<aggregateBudget.maxProviderOperations){
            providerOperations+=1;
            try{
              carryoverOutputSafety=await moderation.check(text,{...usageScope,metadata:{direction:'output_rating',groupChat:true,adultContextCarryover:true}});
            }catch{
              // Missing classification keeps the conservative explicit rating.
            }
          }
          const messageRating=recovered.approved
            ?assistantMessageRating(route,text,carryoverOutputSafety)
            :'safe';
          const committed = await commitMessage(input, action, text, {
            ...finalReply.metadata,
            safetyRepairAttempted:recovered.attempted,
            safetyRepairSucceeded:recovered.attempted&&recovered.approved,
            speakerName,
            speakerSlug: template.slug,
            directorReasonCodes: action.reasonCodes,
            groupEnergy: input.settings.energy,
            chatLanguage:normalizeChatLanguage(context.chatLanguage),
            ...(iosStore ? iosStoreTextPolicy : messageRating==='explicit' ? adultMessagePolicy() : safeMessagePolicy(messageRating)),
            ...privateDialoguePolicyMetadata({policy:liveDialoguePolicy,access:input.adultAccess,conversationMode:'group',safetyDisposition:recovered.approved?'allowed':'redirected',providerRoute:route.provider}),
          });
          const saved=committed?.message;
          if (!saved) {
            await cancelTurn("message_commit_rejected");
            return;
          }
          restrictedTurn=restrictedTurn||saved.content_rating==='explicit';
          lastMessage = saved;
          latestSpeakerId = action.characterInstanceId;
          replyCount += 1;
          markActivity(action.characterInstanceId);
          emit({ type: "message_completed", message: saved });
          if(!committed.created)break;
          const emotionalResidue=deriveEmotionalResidue(canonicalUserText,text);
          if(emotionalResidue)await upsertEmotionalResidue({
            db:input.db,userId:input.userId,continuityId:input.continuityId,
            characterInstanceId:action.characterInstanceId,sourceId:String(saved.id),
            residue:emotionalResidue,
          }).catch((error)=>console.error(JSON.stringify({
            level:'warn',operation:'group_emotional_residue',
            code:error instanceof Error?error.name:'unknown_error',
          })));
          const supernaturalTransition = await persistCharacterLifeTransition({
            db: input.db,
            userId: input.userId,
            continuityId: input.continuityId,
            sourceMessageId: String(saved.id),
            message: text,
            participants: lifeParticipantsFromGroupRoster(liveRoster),
            directedCharacterInstanceIds: action.addresseeInstanceIds,
            conversationId: input.conversation.id,
            sourceRole: "assistant",
            allowedKinds: ["resurrection", "supernatural_return"],
          });
          applyLifeTransitionToGroupRoster(liveRoster, supernaturalTransition);
          if (supernaturalTransition) {
            await track(input.db, input.userId, "character_life_state_changed", {
              characterInstanceId: supernaturalTransition.characterInstanceId,
              conversationId: input.conversation.id,
              from: supernaturalTransition.from,
              to: supernaturalTransition.to,
              transitionKind: supernaturalTransition.kind,
              groupChat: true,
              sourceRole: "assistant",
            });
          }
          if(!route.explicit)await maybeCreateGroupLocationPlanCandidate(input.db, {
            userId: input.userId,
            conversationId: input.conversation.id,
            characterInstanceId: action.characterInstanceId,
            assistantMessageId: String(saved.id),
            assistantText: text,
            context,
          }).catch((error) => console.error(JSON.stringify({
            level: "warn",
            operation: "group_location_plan_candidate",
            conversationId: input.conversation.id,
            code: error instanceof Error ? error.name : "unknown_error",
          })));
          if (action.intent === "answer_user" && !input.photoDeclineReply) {
            if (!route.explicit) {
              await recordDirectedGroupRelationshipTurn(input.db, {
                userId: input.userId,
                continuityId: input.continuityId,
                characterInstanceId: action.characterInstanceId,
              });
            }
            await applyDirectedGroupTrustSignal(input.db, {
              userId: input.userId,
              characterInstanceId: action.characterInstanceId,
              sourceMessageId: String(input.userMessage.id),
              message: canonicalUserText,
              occurredAt: String(input.userMessage.created_at ?? new Date().toISOString()),
              conversationId: input.conversation.id,
              explicit: route.explicit,
            });
          }
          if(!route.explicit)await applyDetectedGroupSocialEvent(input.db, {
            userId: input.userId,
            continuityId: input.continuityId,
            speakerId: action.characterInstanceId,
            addresseeInstanceIds: action.addresseeInstanceIds,
            text,
            roster: liveRoster,
            conversationId: input.conversation.id,
          });
          await track(input.db, input.userId, "group_character_spoke", {
            conversationId: input.conversation.id,
            characterInstanceId: action.characterInstanceId,
            reasonCode: action.reasonCodes[0],
          });
          if(progressive&&replyCount===1){
            timings.mark('primaryCompletedMs');
            emit({type:'primary_completed',turnId:input.turn.id,clientRequestId:input.input.clientRequestId,message:saved});
          }
          if (continuationIndex >= Number(input.plan.continuationBudget ?? 0)) {
            break;
          }
          if(replyCount>=aggregateBudget.maxReplies||visibleOutputCharacters>=aggregateBudget.maxVisibleOutputCharacters||providerOperations>=aggregateBudget.maxProviderOperations)break;
          const [recent, signals] = await Promise.all([
            input.db.from("together_messages").select(
              "speaker_character_instance_id,character_instance_id",
            ).eq("conversation_id", input.conversation.id).eq(
              "role",
              "assistant",
            ).order("conversation_sequence", { ascending: false }).limit(12),
            loadGroupDirectorSignals(
              input.db,
              input.userId,
              input.continuityId,
              liveRoster,
            ),
          ]);
          const recentIds = (recent.data ?? []).map((row: any) =>
            String(
              row.speaker_character_instance_id ?? row.character_instance_id,
            )
          );
          const next = planGroupContinuation({
            originatingMessage: input.sourceMessageText,
            latestMessage: String(lastMessage.content ?? ""),
            latestSpeakerCharacterInstanceId: latestSpeakerId,
            candidates: groupCandidates(
              liveRoster,
              recentIds,
              String(lastMessage.content ?? ""),
              signals,
            ),
            alreadySpokeCharacterInstanceIds: actualActions.filter((item) =>
              item.type === "message"
            ).map((item) => item.characterInstanceId),
            preferredActions: (input.plan.actions as GroupTurnAction[]).slice(1)
              .filter((item) => !usedInitialActionIds.has(item.id)),
            energy: input.settings.energy,
            letThemTalk: Boolean(input.input.letThemTalk),
            continuationIndex: continuationIndex + 1,
          });
          if (!next) break;
          continuationIndex += 1;
          const nextActions = [...actualActions, next];
          const { data: stillLive } = await input.db.from(
            "together_dialogue_turns",
          ).update({
            planned_actions: nextActions,
            updated_at: new Date().toISOString(),
          }).eq("id", input.turn.id).eq("state", "generating").eq(
            "version",
            input.turn.version,
          ).select("id").maybeSingle();
          if (!stillLive) {
            await cancelTurn("continuation_lease_lost");
            return;
          }
          action = next;
        }
        if(replyCount===0&&reactionCount===0){
          await finishConversationTurn(input.db,input.turnLease,"failed",{reason:"no_visible_group_reply"});
          await track(input.db,input.userId,"group_turn_silent",{
            conversationId:input.conversation.id,
            latencyMs:Date.now()-turnStartedAt,
            plannedActionCount:input.plan.actions.length,
          });
          emit({type:"error",error:{code:"PROVIDER_UNAVAILABLE",message:"The group could not finish replying. Please try again.",retryable:true}});
          return;
        }
        const finished = await finishConversationTurn(
          input.db,
          input.turnLease,
          "completed",
        );
        if (!finished) {
          await cancelTurn("completion_rejected");
          return;
        }
        if(!restrictedTurn&&!input.photoDeclineReply)await persistWitnessedGroupMemories(input.db, {
          userId: input.userId,
          continuityId: input.continuityId,
          conversationId: input.conversation.id,
          sourceMessage: input.userMessage,
          participants: input.roster,
        });
        if(!restrictedTurn)await updateAttributedGroupSummary(
          input.db,
          input.conversation.id,
          input.userId,
        );
        if(!restrictedTurn&&providerOperations<aggregateBudget.maxProviderOperations){
          providerOperations+=1;
          waitUntil(consolidateConversationEpisodes({
          db:input.db,userId:input.userId,conversationId:input.conversation.id,
          embed:(text)=>episodeEmbeddings.embed(text,{db:input.db,userId:input.userId,continuityId:input.continuityId,conversationId:input.conversation.id,purpose:"group_conversation_episode"}),
          }).catch((error)=>console.warn(JSON.stringify({level:"warn",operation:"group_episode_consolidation",conversationId:input.conversation.id,message:error instanceof Error?error.message:"unknown_error"}))));
        }
        if(restrictedTurn)await recordAdultGroupSafeContext(input.db,input.userId,input.conversation.id,new Date().toISOString(),String(input.turn.id));
        const latencyMs = Date.now() - turnStartedAt;
        const counts = [...speakerCounts.values()];
        const activityCount = replyCount + reactionCount;
        const maxSpeakerShare = activityCount ? Math.max(0, ...counts) / activityCount : 0;
        await track(input.db, input.userId, "group_turn_yielded", {
          conversationId: input.conversation.id,
          replyCount,
          reactionCount,
          latencyMs,
          firstActivityMs: firstActivityAt ? firstActivityAt - turnStartedAt : null,
          silent: replyCount === 0 && reactionCount === 0,
          uniqueSpeakerCount: speakerCounts.size,
          maxSpeakerShare,
          generationMode:'per_speaker',
          generationProfiles,
          providerOperations,
          visibleOutputCharacters,
        });
        if (input.input.letThemTalk) {
          await track(input.db, input.userId, "group_let_them_talk_completed", {
            conversationId: input.conversation.id,
            replyCount,
            reactionCount,
          });
        }
        emit({
          type: "turn_yielded",
          turnId: input.turn.id,
          replyCount,
          reactionCount,
        });
      } catch (error) {
        if(turnAbort.signal.aborted){await finishConversationTurn(input.db,input.turnLease,"cancelled");await cancelTurn("superseded");return;}
        await track(input.db, input.userId, "group_turn_failed", {
          conversationId: input.conversation.id,
          latencyMs: Date.now() - turnStartedAt,
          firstActivityMs: firstActivityAt ? firstActivityAt - turnStartedAt : null,
          replyCount,
          reactionCount,
          errorCode: error instanceof AppError ? error.code : "PROVIDER_UNAVAILABLE",
        });
        await finishConversationTurn(input.db, input.turnLease, "failed", {
          errorCode: error instanceof AppError
            ? error.code
            : "PROVIDER_UNAVAILABLE",
        });
        const safe = error instanceof AppError ? error : new AppError(
          "PROVIDER_UNAVAILABLE",
          "The group needs a moment before replying.",
          503,
          true,
        );
        emit({
          type: "error",
          error: {
            code: safe.code,
            message: safe.message,
            retryable: safe.retryable,
          },
        });
      } finally {
        clearInterval(heartbeat);
        try {
          timings.report({mode:"group",streamProtocol:progressive?2:1});
          if (open) {
            controller.close();
            open = false;
          }
        } finally {
          releaseBackground();
        }
      }
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "X-Correlation-ID": input.correlationId,
    },
  });
}

async function maybeCreateGroupLocationPlanCandidate(db: any, input: {
  userId: string;
  conversationId: string;
  characterInstanceId: string;
  assistantMessageId: string;
  assistantText: string;
  context: Record<string, any>;
}) {
  const activePlan = input.context.currentScene?.activePlan;
  if (activePlan?.sourceConversationId === input.conversationId &&
    ["scheduled", "active"].includes(String(activePlan.status))) return null;
  const worldId = String(
    input.context.place?.world?.id ?? input.context.location?.world_id ?? "",
  );
  if (!worldId) return null;
  let locations: PlannableLocationMention[] = (input.context.planningCatalog ?? [])
    .map((item: Record<string, any>) => ({
      id: String(item.id),
      worldId: String(item.worldId),
      worldSlug: String(item.worldSlug ?? input.context.place?.world?.slug ?? ""),
      name: String(item.name),
      slug: String(item.slug),
      category: String(item.category),
      activities: (item.activities ?? []).map(String),
      dateTypes: (item.dateTypes ?? []).map(String),
      aliases: (item.aliases ?? []).map(String),
      private: item.privacy === "private",
    }));
  if (!locations.length) {
    const { data, error } = await db.from("together_locations").select(
      "id,world_id,name,slug,category,possible_activities,metadata,together_worlds(slug)",
    ).eq("world_id", worldId).or(`owner_user_id.is.null,owner_user_id.eq.${input.userId}`).is("archived_at",null);
    if (error) return null;
    locations = (data ?? []).map((item: Record<string, any>) => ({
      id: String(item.id),
      worldId: String(item.world_id),
      worldSlug: String(item.together_worlds?.slug ?? input.context.place?.world?.slug ?? ""),
      name: String(item.name),
      slug: String(item.slug),
      category: String(item.category),
      activities: (item.possible_activities ?? []).map(String),
      dateTypes: (item.metadata?.date_types ?? []).map(String),
      aliases: (item.metadata?.aliases ?? []).map(String),
      private: item.metadata?.private === true,
    }));
  }
  const currentLocationId = String(input.context.currentScene?.locationId ?? "");
  const match = matchAssistantLocationPlan(input.assistantText, locations, {
    excludeLocationIds: currentLocationId ? [currentLocationId] : [],
  });
  if (!match) return null;
  const { data: pending } = await db.from("together_conversation_actions")
    .select("id,payload").eq("user_id", input.userId).eq(
      "conversation_id",
      input.conversationId,
    ).eq("status", "pending").limit(20);
  if ((pending ?? []).some((item: Record<string, any>) =>
    String(item.payload?.locationId ?? "") === match.locationId
  )) return null;
  const now = new Date();
  const { data: dismissals } = await db.from("together_conversation_actions")
    .select("payload,updated_at").eq("user_id", input.userId).eq(
      "conversation_id",
      input.conversationId,
    ).eq("candidate_type", "plan_create").eq("status", "dismissed").gte(
      "updated_at",
      new Date(now.getTime() - LOCATION_PLAN_DISMISSAL_COOLDOWN_MS).toISOString(),
    ).order("updated_at", { ascending: false }).limit(20);
  if (isLocationPlanDismissalCoolingDown(match.locationId, dismissals ?? [], now)) {
    return null;
  }
  const payload = {
    activityIntent: match.activityLabel,
    activityKey: match.activityKey,
    locationId: match.locationId,
    location: match.locationName,
    locationSlug: match.locationSlug,
    worldSlug: match.worldSlug,
    title: match.title,
    trigger: "assistant_location_mention",
    reasoningCode: "assistant_location_mention",
    matchedPhrase: match.matchedPhrase,
    requiresConfirmation: true,
    groupPlan: true,
  };
  const { data: created, error: createError } = await db.from(
    "together_conversation_actions",
  ).insert({
    user_id: input.userId,
    character_instance_id: input.characterInstanceId,
    conversation_id: input.conversationId,
    assistant_message_id: input.assistantMessageId,
    candidate_type: "plan_create",
    status: "pending",
    payload,
    confidence: .96,
    expires_at: new Date(now.getTime() + 24 * 3_600_000).toISOString(),
    updated_at: now.toISOString(),
  }).select("*").maybeSingle();
  if (createError || !created) return null;
  await writeConversationEvent(db, {
    userId: input.userId,
    characterInstanceId: input.characterInstanceId,
    conversationId: input.conversationId,
    eventType: "plan_proposed",
    entityType: "conversation_action",
    entityId: created.id,
    metadata: { ...payload, candidateType: "plan_create", resolution: "pending" },
  });
  await track(db, input.userId, "plan_proposal_created", {
    type: "plan_create",
    conversationId: input.conversationId,
    source: "group_chat_location_mention",
  });
  return created;
}

async function commitMessage(
  input: any,
  action: GroupTurnAction,
  content: string,
  metadata: Record<string, unknown>,
) {
  const { data } = await input.db.rpc("kivelle_commit_group_message_v2", {
    p_turn_id: input.turn.id,
    p_version: input.turn.version,
    p_speaker_character_instance_id: action.characterInstanceId,
    p_content: content,
    p_provider_metadata: {
      ...metadata,
      groupActionId: action.id,
      groupIntent: action.intent,
      addresseeInstanceIds: action.addresseeInstanceIds,
    },
  });
  const committed=Array.isArray(data)?data[0]:data;
  if (!committed?.message_id) return null;
  const { data: message } = await input.db.from("together_messages").select("*").eq(
    "id",
    committed.message_id,
  ).single();
  return message?{message,created:committed.created===true}:null;
}
type GroupDirectorSignals = {
  relationships: Map<string, any>;
  social: Map<string, { affinity: number; tension: number }>;
};
async function loadGroupDirectorSignals(
  db: any,
  userId: string,
  continuityId: string,
  roster: any[],
): Promise<GroupDirectorSignals> {
  const ids = roster.map((row) => String(row.character_instance_id));
  const [relationships, socialRows] = await Promise.all([
    db.from("together_relationship_states").select(
      "character_instance_id,affinity,familiarity,trust,comfort,conflict",
    ).eq("user_id", userId).eq("continuity_id", continuityId).in(
      "character_instance_id",
      ids,
    ),
    db.from("together_character_social_states").select(
      "character_a_instance_id,character_b_instance_id,affinity,tension",
    ).eq("user_id", userId).eq("continuity_id", continuityId),
  ]);
  const relationshipMap = new Map<string, any>(
      (relationships.data ?? []).map((
        row: any,
      ) => [String(row.character_instance_id), row]),
    ),
    social = new Map<string, { affinity: number; tension: number }>();
  for (const id of ids) {
    const relevant = (socialRows.data ?? []).filter((row: any) =>
      String(row.character_a_instance_id) === id ||
      String(row.character_b_instance_id) === id
    );
    social.set(id, {
      affinity: relevant.length
        ? average(relevant.map((row: any) => Number(row.affinity ?? 50))) / 100
        : .5,
      tension: relevant.length
        ? average(relevant.map((row: any) => Number(row.tension ?? 0))) / 100
        : 0,
    });
  }
  return { relationships: relationshipMap, social };
}
function groupCandidates(
  roster: any[],
  recentSpeakerIds: string[],
  message = "",
  signals: GroupDirectorSignals = {
    relationships: new Map(),
    social: new Map(),
  },
): GroupSpeakerCandidate[] {
  const terms = message.normalize("NFKC").toLocaleLowerCase().split(
    /[^\p{L}\p{N}]+/u,
  ).filter((term) => term.length >= 4);
  return roster.map((participant) => {
    const instance = participant.together_character_instances ?? {},
      template = instance.together_character_templates ?? {},
      version = instance.together_character_versions ?? {},
      personality = version.personality_config ?? {},
      id = String(instance.id),
      relationship = signals.relationships.get(id) ?? {},
      social = signals.social.get(id) ?? { affinity: .5, tension: 0 },
      activity = String(instance.current_activity ?? ""),
      interruptibility = String(instance.current_interruptibility ?? "open"),
      busy = /\b(?:work|meeting|shift|appointment|driving|asleep|sleeping)\b/i
        .test(activity);
    const recentSpeakerCount = recentSpeakerIds.filter((speakerId) =>
      speakerId === id
    ).length;
    let consecutiveSpeakerCount = 0;
    for (const speakerId of recentSpeakerIds) {
      if (speakerId !== id) break;
      consecutiveSpeakerCount += 1;
    }
    const knowledgeText = `${template.name ?? ""} ${
        template.occupation ?? ""
      } ${template.archetype ?? ""} ${
        (template.tags ?? []).join?.(" ") ?? ""
      } ${activity}`.toLocaleLowerCase(),
      matches = terms.filter((term) => knowledgeText.includes(term)).length;
    return {
      characterInstanceId: id,
      name: String(template.name ?? "Companion"),
      available: !["unavailable", "sleeping"].includes(interruptibility) &&
        !/\b(?:asleep|sleeping)\b/i.test(activity) &&
        groupParticipantCanSpeak(participant),
      socialEnergy: Math.max(
        0,
        Math.min(
          1,
          Number(personality.social_energy ?? personality.extraversion ?? .5) -
            (busy ? .2 : 0),
        ),
      ),
      directness: Number(personality.directness ?? .5),
      knowledgeRelevance: Math.min(1, .35 + matches * .18),
      relationshipRelevance: Math.min(
        1,
        (Number(relationship.trust ?? 0) +
          Number(relationship.familiarity ?? 0) +
          Number(relationship.comfort ?? 0)) / 300,
      ),
      affinityWithUser: Math.min(1, Number(relationship.affinity ?? 50) / 100),
      affinityWithOthers: social.affinity,
      tensionWithOthers: social.tension,
      recentSpeakerCount,
      consecutiveSpeakerCount,
    };
  });
}
function average(values: number[]): number {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 50;
}
async function persistWitnessedGroupMemories(
  db: any,
  input: {
    userId: string;
    continuityId: string;
    conversationId: string;
    sourceMessage: any;
    participants: any[];
  },
) {
  if(input.sourceMessage.visibility_scope!=="all"||!["safe","suggestive"].includes(String(input.sourceMessage.content_rating)))return;
  const candidates = extractMemoryCandidates(
    String(input.sourceMessage.content ?? ""),
  ).filter((candidate: any) => candidate.confidence >= .8);
  if (!candidates.length) return;
  const { data: active } = await db.from("together_conversation_participants")
    .select(
      "character_instance_id,witnessed_from_sequence,witnessed_to_sequence",
    ).eq("conversation_id", input.conversationId).is("left_at", null).lte(
      "witnessed_from_sequence",
      Number(input.sourceMessage.conversation_sequence),
    );
  const recipients = (active ?? []).filter((participant: any) =>
    participant.witnessed_to_sequence == null ||
    Number(participant.witnessed_to_sequence) >=
      Number(input.sourceMessage.conversation_sequence)
  );
  const rows = recipients.flatMap((participant: any) =>
    candidates.map((candidate: any) => ({
      user_id: input.userId,
      continuity_id: input.continuityId,
      character_instance_id: String(participant.character_instance_id),
      memory_type: candidate.memoryType,
      canonical_text: candidate.canonicalText,
      dedupe_key: candidate.dedupeKey,
      subject_key: candidate.dedupeKey,
      importance: candidate.importance,
      confidence: candidate.confidence,
      sensitivity_category: candidate.sensitivityCategory ?? "none",
      source_message_id: input.sourceMessage.id,
      status: "active",
      pinned: false,
      visibility: "group_visible",
      group_conversation_id: input.conversationId,
      learned_conversation_sequence: input.sourceMessage.conversation_sequence,
      content_rating:input.sourceMessage.content_rating,visibility_scope:"all",moderation_version:"safe-group-memory-v2",
      metadata: {
        ...(candidate.metadata ?? {}),
        learnedInGroup: true,
        conversationId: input.conversationId,
      },
    }))
  );
  if (rows.length) {
    await db.from("together_memories").upsert(rows, {
      onConflict: "character_instance_id,dedupe_key",
    });
  }
}
async function updateAttributedGroupSummary(
  db: any,
  conversationId: string,
  userId: string,
) {
  const [{ data }, { data: participants }] = await Promise.all([
    db.from("together_messages").select(
      "role,content,speaker_character_instance_id,character_instance_id,provider_metadata,conversation_sequence",
    ).eq("conversation_id", conversationId).order("conversation_sequence", {
      ascending: false,
    }).limit(30),
    db.from("together_conversation_participants").select(
      "id,witnessed_from_sequence,witnessed_to_sequence,metadata",
    ).eq("conversation_id", conversationId).eq("user_id", userId).is(
      "left_at",
      null,
    ),
  ]);
  if (!data?.length) return;
  const chronological = data.reverse().filter((message: any) => message.provider_metadata?.uiHidden !== true);
  if(!chronological.length)return;
  const format = (message: any) =>
      message.role === "user"
        ? `USER: ${String(message.content).slice(0, 260)}`
        : `${String(message.provider_metadata?.speakerName ?? "COMPANION")} [${
          String(
            message.speaker_character_instance_id ??
              message.character_instance_id,
          )
        }]: ${String(message.content).slice(0, 260)}`,
    lines = chronological.map(format),
    now = new Date().toISOString();
  await db.from("together_conversations").update({
    summary: `Participant-attributed recent group state:\n${lines.join("\n")}`
      .slice(-7000),
    summary_message_count: chronological.length,
    summary_through: now,
    summary_through_sequence: Math.max(...chronological.map((message: any) => Number(message.conversation_sequence ?? 0))),
    updated_at: now,
  }).eq("id", conversationId).eq("user_id", userId);
  await Promise.all((participants ?? []).map((participant: any) => {
    const witnessed = chronological.filter((message: any) =>
      Number(message.conversation_sequence ?? 0) >=
        Number(participant.witnessed_from_sequence ?? 1) &&
      (participant.witnessed_to_sequence == null ||
        Number(message.conversation_sequence ?? 0) <=
          Number(participant.witnessed_to_sequence))
    );
    const groupSummary = `Participant-attributed witnessed group state:\n${
      witnessed.map(format).join("\n")
    }`.slice(-7000);
    return db.from("together_conversation_participants").update({
      metadata: {
        ...(participant.metadata ?? {}),
        groupSummary,
        summaryThroughSequence: witnessed.at(-1)?.conversation_sequence ?? null,
      },
      updated_at: now,
    }).eq("id", participant.id).eq("user_id", userId).is("left_at", null);
  }));
}
async function recordDirectedGroupRelationshipTurn(
  db: any,
  input: { userId: string; continuityId: string; characterInstanceId: string },
) {
  const { data: relationship } = await db.from("together_relationship_states")
    .select("interaction_turn_count,conversation_count").eq(
      "user_id",
      input.userId,
    ).eq("continuity_id", input.continuityId).eq(
      "character_instance_id",
      input.characterInstanceId,
    ).maybeSingle();
  if (!relationship) return;
  await db.from("together_relationship_states").update({
    interaction_turn_count: Number(relationship.interaction_turn_count ?? 0) +
      1,
    conversation_count: Number(relationship.conversation_count ?? 0) + 1,
    last_interaction_quality: "casual",
    updated_at: new Date().toISOString(),
  }).eq("user_id", input.userId).eq("continuity_id", input.continuityId).eq(
    "character_instance_id",
    input.characterInstanceId,
  );
}

async function applyDirectedGroupTrustSignal(
  db: any,
  input: {
    userId: string;
    characterInstanceId: string;
    sourceMessageId: string;
    message: string;
    occurredAt: string;
    conversationId: string;
    explicit: boolean;
  },
) {
  if (Deno.env.get("KIVELLE_TRUST_CONSEQUENCES_V2") === "false") return;
  const consequence = classifyDeterministicTrustConsequence(input.message, { allowThreatClassification: !input.explicit });
  const repair = consequence ? null : classifyDeterministicTrustRepair(input.message);
  if (!consequence && !repair) return;

  const { data, error } = consequence
    ? await db.rpc("kivelle_apply_trust_consequence_v2", {
      p_user_id: input.userId,
      p_character_instance_id: input.characterInstanceId,
      p_source_id: input.sourceMessageId,
      p_kind: consequence.kind,
      p_severity: consequence.severity,
      p_confidence: consequence.confidence,
      p_reason_code: consequence.reasonCode,
      p_evidence_basis: consequence.evidenceBasis,
      p_event_source: consequence.source,
      p_repairable: consequence.repairable,
      p_occurred_at: input.occurredAt,
    })
    : await db.rpc("kivelle_apply_trust_repair_v2", {
      p_user_id: input.userId,
      p_character_instance_id: input.characterInstanceId,
      p_source_id: input.sourceMessageId,
      p_confidence: repair!.confidence,
      p_apology: repair!.apology,
      p_accountability: repair!.accountability,
      p_corrective_action: repair!.correctiveAction,
      p_reason_code: repair!.reasonCode,
      p_occurred_at: input.occurredAt,
    });
  if (error) {
    console.error(JSON.stringify({
      level: "error",
      operation: consequence ? "apply_group_trust_consequence" : "apply_group_trust_repair",
      conversationId: input.conversationId,
      code: error.code ?? "TRUST_SIGNAL_FAILED",
    }));
    return;
  }
  await track(db, input.userId, consequence ? "relationship_trust_consequence" : "relationship_trust_repair", {
    conversationId: input.conversationId,
    characterInstanceId: input.characterInstanceId,
    groupChat: true,
    ...(consequence ? { kind: consequence.kind, severity: consequence.severity } : {}),
    applied: data?.applied === true,
    result: String(data?.reason ?? "unknown"),
  });
}

async function applyDetectedGroupSocialEvent(
  db: any,
  input: {
    userId: string;
    continuityId: string;
    speakerId: string;
    addresseeInstanceIds: string[];
    text: string;
    roster: any[];
    conversationId: string;
  },
) {
  const lower = input.text.toLocaleLowerCase(),
    event = classifyGroupSocialEvent(input.text);
  if (!event) return;
  const target = input.roster.find((row: any) =>
    String(row.character_instance_id) !== input.speakerId &&
    (input.addresseeInstanceIds.includes(String(row.character_instance_id)) ||
      lower.includes(
        String(
          row.together_character_instances?.together_character_templates
            ?.name ?? "",
        ).split(" ")[0]?.toLocaleLowerCase() ?? "",
      ))
  );
  if (!target) return;
  const targetId = String(target.character_instance_id),
    a = input.speakerId < targetId ? input.speakerId : targetId,
    b = input.speakerId < targetId ? targetId : input.speakerId,
    { data: existing } = await db.from("together_character_social_states")
      .select("*").eq("continuity_id", input.continuityId).eq(
        "character_a_instance_id",
        a,
      ).eq("character_b_instance_id", b).maybeSingle(),
    delta = boundedGroupSocialDelta(event, .6, .8),
    now = new Date().toISOString();
  const row = {
    user_id: input.userId,
    continuity_id: input.continuityId,
    character_a_instance_id: a,
    character_b_instance_id: b,
    relationship_type: existing?.relationship_type ?? "acquaintance",
    familiarity: Math.max(
      0,
      Math.min(100, Number(existing?.familiarity ?? 0) + delta.familiarity),
    ),
    affinity: Math.max(
      0,
      Math.min(100, Number(existing?.affinity ?? 0) + delta.affinity),
    ),
    tension: Math.max(
      0,
      Math.min(100, Number(existing?.tension ?? 0) + delta.tension),
    ),
    recent_direction: delta.affinity > 0
      ? "warming"
      : delta.tension > 0
      ? "strained"
      : "steady",
    metadata: {
      ...(existing?.metadata ?? {}),
      lastGroupConversationId: input.conversationId,
      lastSemanticEvent: event,
      lastSemanticEventAt: now,
    },
    updated_at: now,
  };
  if (existing) {
    await db.from("together_character_social_states").update(row).eq(
      "id",
      existing.id,
    ).eq("user_id", input.userId);
  } else {await db.from("together_character_social_states").insert({
      ...row,
      created_at: now,
    });}
}
function completedReplay(
  correlationId: string,
  turn: any,
  messages: any[],
  access:{authorizedWebAdult:boolean;authorizedPrivateAdultText:boolean;iosStore?:boolean},
): Response {
  const visible=projectConversationRows(messages,access);
  const payload = [
    { type: "turn_started", turnId: turn?.id, replayed: true },
    ...visible.map((message) => ({ type: "message_completed", message })),
    { type: "turn_yielded", turnId: turn?.id, replayed: true },
  ];
  return new Response(
    payload.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "X-Correlation-ID": correlationId,
      },
    },
  );
}

function safeMessagePolicy(rating:'safe'|'suggestive'='safe'){return{contentRating:rating,visibilityScope:'all',moderationVersion:'web-adult-v1'};}
function adultMessagePolicy(){return{contentRating:'explicit',visibilityScope:'all',moderationVersion:'private-adult-text-v1',adultAuthorized:true,safeBridge:'You and your companions shared a more intimate moment and grew closer.'};}
async function recordAdultGroupSafeContext(db:any,userId:string,conversationId:string,at:string,turnId:string){
  const[{data},{data:messages}]=await Promise.all([db.from('together_conversations').select('canonical_context,safe_context').eq('id',conversationId).eq('user_id',userId).maybeSingle(),db.from('together_messages').select('role,content,provider_metadata').eq('user_id',userId).eq('dialogue_turn_id',turnId).order('conversation_sequence')]);if(!data)return;
  const exchange=(messages??[]).map((message:any)=>`${message.role==='user'?'USER':String(message.provider_metadata?.speakerName??'COMPANION').toUpperCase()}: ${String(message.content??'').trim()}`).join('\n');
  const userText=(messages??[]).filter((message:any)=>message.role==='user').map((message:any)=>String(message.content??'')).join('\n'),assistantText=(messages??[]).filter((message:any)=>message.role==='assistant').map((message:any)=>String(message.content??'')).join('\n');
  const priorCanonical=String(data.canonical_context?.summary??'').trim(),priorSafe=String(data.safe_context?.summary??'').trim(),bridge=await deriveSafeRelationalSummary({analysis:safeSummaryAnalysis,moderation,userText,assistantText,group:true,usageScope:{db,userId,conversationId,contentMode:'explicit',metadata:{pipeline:'safe_relational_summary',groupChat:true}}});
  const canonicalSummary=[priorCanonical,exchange].filter(Boolean).join('\n\n').slice(-4_000),safeSummary=(priorSafe.endsWith(bridge)?priorSafe:[priorSafe,bridge].filter(Boolean).join('\n\n')).slice(-2_000);
  await db.from('together_conversations').update({canonical_context:{...(data.canonical_context??{}),summary:canonicalSummary,lastAdultExchangeAt:at,projectionVersion:'private-adult-text-v1'},safe_context:{...(data.safe_context??{}),summary:safeSummary,relationshipDevelopment:bridge,updatedAt:at,projectionVersion:'private-adult-text-v1'},updated_at:at}).eq('id',conversationId).eq('user_id',userId);
}

async function waitForCompletedGroupTurn(db:any,userId:string,turnId:string,timeoutMs=20_000):Promise<{turn:any;messages:any[]}|null>{
  const deadline=Date.now()+timeoutMs;
  do{
    const{data:turn}=await db.from("together_dialogue_turns").select("*").eq("id",turnId).eq("user_id",userId).maybeSingle();
    if(!turn)return null;
    if(["completed","yielded","failed","cancelled"].includes(String(turn.state))){
      const{data:messages}=await db.from("together_messages").select("*").eq("user_id",userId).eq("dialogue_turn_id",turnId).order("conversation_sequence");
      if(turn.state==="completed"||turn.state==="yielded"||(messages?.length??0)>0)return{turn,messages:messages??[]};
      return null;
    }
    if(Date.now()>=deadline)break;
    await new Promise((resolve)=>setTimeout(resolve,500));
  }while(Date.now()<deadline);
  return null;
}
