import { projectIosStoreConversation, requireIosStoreCharacter, requireIosStoreConversation, requireIosStoreInstance } from '../_shared/ios-store-safety.ts';
import { imagePreviewUrl, signImagePreviews } from '../_shared/media-image-previews.ts';
import { contextCostActivation } from '../../../packages/together-domain/src/context-cost-confirmation.ts';
import { contextPreferences, normalizeContextPreference } from '../../../packages/together-domain/src/chat-context.ts';
import { validateChatTestSetting } from '../_shared/kivelle-chat-model-test.ts';
import { chatTestSelections } from '../../../packages/together-domain/src/chat-model-test.ts';
import { z } from "zod";
import {
  commonGroupWorldId,
  currentGroupPlan,
  defaultGroupTitle,
  groupPlanBlockingParticipantRemoval,
} from "../../../packages/together-domain/src/index.ts";
import { chatLanguagePreferences } from "../../../packages/together-domain/src/chat-language.ts";
import { projectConversationRows, signProjectedAttachments } from "../_shared/content-projection.ts";
import { issueAdultAssetUrl, resolveAdultAccess, type AdultAccessContext } from "../_shared/web-adult-access.ts";
import { parseBody } from "../_shared/body.ts";
import { authenticated, enforceRateLimit } from "../_shared/context.ts";
import { json, serve } from "../_shared/http.ts";
import { activeContinuity } from "../_shared/together-continuity.ts";
import {
  activeGroupParticipants,
  normalizeGroupSettings,
  requireGroupChatAccess,
  requireOwnedGroupConversation,
} from "../_shared/kivelle-group-chat.ts";
import { eligibleGroupInstances } from "../_shared/kivelle-group-eligibility.ts";
import { track } from "../_shared/together.ts";
import { AppError } from "../_shared/types.ts";
import { conversationArchiveFields } from "../_shared/together-conversation-archive.ts";
import { activeConversationLimitError, enforceActiveConversationLimit, isActiveConversationLimitDatabaseError } from "../_shared/kivelle-subscription.ts";
import { normalizeChatDynamism,normalizeReasoningPreference,reasoningPreferenceAllowedForTier,reconcileReasoningPreferenceForTier } from "../../../packages/together-domain/src/chat-generation.ts";
import { characterAdultStatusFromGroupParticipant, privateTextProjectionAuthorizedForConversation } from "../_shared/private-adult-text-policy.ts";
import { chatBubbleColorValues, normalizeChatBubbleColor } from "../../../packages/together-domain/src/chat-appearance.ts";
import { ensurePulseInstance, requireFreshWorldPulse } from "../_shared/world-pulse-handoff.ts";
import { worldPulseV2Enabled } from "../_shared/kivelle-world-pulse-v2.ts";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create_from_world_pulse"), occurrenceId: z.string().uuid(), requestId: z.string().uuid() }),
  z.object({
    action: z.literal("create"),
    characterInstanceIds: z.array(z.string().uuid()).min(2).max(5),
    worldId: z.string().uuid().optional(),
    title: z.string().trim().max(80).optional(),
    requestId: z.string().min(8).max(120),
  }),
  z.object({
    action: z.literal("create_from_scene"),
    sceneId: z.string().uuid(),
    title: z.string().trim().max(80).optional(),
    requestId: z.string().min(8).max(120),
  }),
  z.object({ action: z.literal("detail"), conversationId: z.string().uuid(), messageLimit:z.number().int().min(20).max(80).default(60), markRead:z.boolean().default(true) }),
  z.object({ action: z.literal("read"), conversationId: z.string().uuid() }),
  z.object({ action: z.literal("changes"), conversationId: z.string().uuid(), since:z.string().datetime() }),
  z.object({
    action: z.literal("messages"),
    conversationId: z.string().uuid(),
    before: z.string().datetime().optional(),
    beforeSequence: z.number().int().positive().optional(),
    limit: z.number().int().min(20).max(60).default(50),
  }).refine((value) => value.beforeSequence !== undefined || value.before !== undefined, {
    message: "A message cursor is required.",
  }),
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("fresh"),
    conversationId: z.string().uuid(),
    requestId: z.string().min(8).max(120),
  }),
  z.object({
    action: z.literal("set_favorite"),
    conversationId: z.string().uuid(),
    favorite: z.boolean(),
  }),
  z.object({
    action: z.literal("rename"),
    conversationId: z.string().uuid(),
    title: z.string().trim().min(1).max(80),
  }),
  z.object({ action: z.literal("quick_actions"), conversationId: z.string().uuid(), quickActions: z.array(z.enum(['voice','continue','memory','favorite','photo','activity','plan','reply','copy','spice'])).max(6).refine((items) => new Set(items).size === items.length) }),
  z.object({
    action: z.literal("settings"),
    conversationId: z.string().uuid(),
    title: z.string().trim().max(80).nullable().optional(),
    responseStyle: z.enum(["texting", "paragraph"]).optional(),
    textSize: z.enum(["small", "medium", "large"]).optional(),
    contentMode:z.enum(["standard","romance","mature","explicit"]).optional(),
    chatLanguage: z.enum(chatLanguagePreferences).optional(),
    chatDynamism:z.union([z.literal(0),z.literal(25),z.literal(50),z.literal(75),z.literal(100)]).optional(),
    reasoningPreference:z.enum(['auto','none','low','medium','high']).optional(), contextPreference:z.enum(contextPreferences).optional(), veniceTestModel:z.enum(chatTestSelections).optional(),
    userBubbleColor:z.enum(chatBubbleColorValues).optional(),
    companionBubbleColor:z.enum(chatBubbleColorValues).optional(),
    responseMode: z.enum(["automatic", "choose_speaker"]),
    energy: z.enum(["quiet", "balanced", "lively"]),
    notificationMode: z.enum(["all", "mentions", "muted"]).optional(),
  }),
  z.object({
    action: z.literal("cancel_turn"),
    conversationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("add_participant"),
    conversationId: z.string().uuid(),
    characterInstanceId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("remove_participant"),
    conversationId: z.string().uuid(),
    characterInstanceId: z.string().uuid(),
  }),
  z.object({ action: z.literal("archive"), conversationId: z.string().uuid() }),
]);

serve(async (request, correlationId) => {
  const { user, db } = await authenticated(request);
  const adultAccess=await resolveAdultAccess(request,user,db);
  const security={request,access:adultAccess,userId:user.id};
  const input = await parseBody(request, schema);
  const continuity = await activeContinuity(db, user.id);
  const subscription = await requireGroupChatAccess(db, user.id);
  const iosStore = adultAccess.client_surface === 'ios';
  if (iosStore && 'conversationId' in input) await requireIosStoreConversation(db, user.id, input.conversationId);
  if (iosStore && 'characterInstanceId' in input) await requireIosStoreInstance(db, user.id, input.characterInstanceId);
  if (input.action === "create" || input.action === "create_from_scene" || input.action === "create_from_world_pulse") {
    if (input.action === "create_from_world_pulse" && !worldPulseV2Enabled()) throw new AppError("NOT_FOUND", "World Pulse is unavailable.", 404);
    const pulse = input.action === "create_from_world_pulse"
      ? await requireFreshWorldPulse({ db, userId: user.id, continuityId: continuity.id, occurrenceId: input.occurrenceId, iosStore })
      : null;
    if (iosStore && pulse) {
      if (!iosStorePlaceTextAllowed(pulse.occurrence.group_message_snapshot)) throw new AppError('NOT_FOUND', 'This World Pulse is unavailable.', 404);
      for (const template of pulse.templates.values()) requireIosStoreCharacter(template);
    }
    if (pulse && pulse.participants.length < 2) throw new AppError("VALIDATION_FAILED", "This event has one participant. Open a direct chat.", 400);
    await enforceRateLimit(db, user.id, "together_group_create", 12, 3600);
    if (pulse) {
      const linked = await db.from("together_conversations").select("*").eq("user_id", user.id)
        .eq("continuity_id", continuity.id).eq("kind", "group").is("archived_at", null).is("user_archived_at", null)
        .contains("metadata", { worldPulseOccurrenceId: pulse.occurrence.id }).maybeSingle();
      if (linked.data) {
        const detail = await groupDetail(db, user.id, continuity.id, linked.data, true, 60, undefined, security);
        return json({ data: { ...detail, draft: String(pulse.occurrence.group_message_snapshot ?? "") }, correlationId }, 200, correlationId);
      }
    }
    const existing = await db.from("together_conversations").select("*").eq(
      "user_id",
      user.id,
    ).eq("continuity_id", continuity.id).eq("kind", "group").contains(
      "metadata",
      { groupCreateRequestId: input.requestId },
    ).maybeSingle();
    if (existing.data) {
      return json(
        {
          data: await groupDetail(db, user.id, continuity.id, existing.data,true,60,undefined,security),
          correlationId,
        },
        200,
        correlationId,
      );
    }
    // Check before meeting any as-yet-unmet Pulse residents. The database
    // trigger remains the final concurrency guard for the conversation limit.
    await enforceActiveConversationLimit(db,user.id,subscription.capabilities);
    let ids: string[],
      addedBy: "user" | "shared_scene" = "user",
      sceneId: string | undefined;
    if (pulse) {
      ids = [];
      for (const participant of pulse.participants) {
        const template = pulse.templates.get(String(participant.character_template_id));
        if (!template) throw new AppError("CONFLICT", "A companion in this event is unavailable.", 409);
        if (iosStore) requireIosStoreCharacter(template);
        const instance = await ensurePulseInstance({ db, userId: user.id, continuityId: continuity.id, occurrence: pulse.occurrence, template });
        ids.push(String(instance.id));
      }
    } else if (input.action === "create_from_scene") {
      const { data: scene } = await db.from("together_scene_sessions").select(
        "id,user_id,continuity_id",
      ).eq("id", input.sceneId).eq("user_id", user.id).eq(
        "continuity_id",
        continuity.id,
      ).maybeSingle();
      if (!scene) {
        throw new AppError(
          "NOT_FOUND",
          "That Shared Scene is unavailable.",
          404,
        );
      }
      const { data: participants } = await db.from(
        "together_scene_participants",
      ).select("character_instance_id").eq("scene_session_id", scene.id).order(
        "joined_at",
      );
      ids = [
        ...new Set(
          (participants ?? []).map((row: any) =>
            String(row.character_instance_id)
          ),
        ),
      ].slice(0, 5);
      addedBy = "shared_scene";
      sceneId = scene.id;
    } else if (input.action === "create") ids = [...new Set(input.characterInstanceIds)];
    else throw new AppError("INTERNAL_ERROR", "Pulse roster could not be prepared.", 500);
    if (ids.length < 2 || ids.length > 5) {
      throw new AppError(
        "VALIDATION_FAILED",
        "Choose 2 to 5 companions for a group.",
        400,
      );
    }
    if (iosStore) for (const id of ids) await requireIosStoreInstance(db, user.id, id);
    const instances = await eligibleGroupInstances(
      db,
      user.id,
      continuity.id,
      ids,
    );
    if (instances.length !== ids.length) {
      throw new AppError(
        "FORBIDDEN",
        "Only companions you have met in this Life can join a group.",
        403,
      );
    }
    const ordered = ids.map((id) =>
      instances.find((instance: any) => String(instance.id) === id)!
    );
    const groupWorldId = await requireCommonResidentWorld(db, ordered);
    if (pulse && String(groupWorldId) !== String(pulse.occurrence.world_id))
      throw new AppError("CONFLICT", "The event cast no longer belongs to this world.", 409);
    if (
      input.action === "create" && input.worldId &&
      input.worldId !== groupWorldId
    ) {
      throw new AppError(
        "CONFLICT",
        "Those companions no longer match the selected world. Refresh and try again.",
        409,
        true,
      );
    }
    const title = ("title" in input ? input.title?.trim() : undefined) ||
      defaultGroupTitle(
        ordered.map((instance: any) =>
          String(instance.together_character_templates?.name ?? "Companion")
        ),
      );
    if (pulse) {
      const created = await db.rpc("kivelle_world_pulse_create_group", {
        p_user_id: user.id, p_continuity_id: continuity.id, p_occurrence_id: pulse.occurrence.id,
        p_request_id: input.requestId, p_instance_ids: ids, p_title: title,
      });
      if (created.error || !created.data) {
        if (isActiveConversationLimitDatabaseError(created.error)) throw activeConversationLimitError(subscription.capabilities);
        throw new AppError("INTERNAL_ERROR", "The World Pulse group could not be opened.", 500, true);
      }
      const saved = await db.from("together_conversations").select("*").eq("id", created.data)
        .eq("user_id", user.id).eq("continuity_id", continuity.id).single();
      if (saved.error || !saved.data) throw new AppError("INTERNAL_ERROR", "The World Pulse group could not be loaded.", 500, true);
      const detail = await groupDetail(db, user.id, continuity.id, saved.data, true, 60, undefined, security);
      console.info(JSON.stringify({ metric: 'world_pulse_v2_group_handoff', occurrenceId: pulse.occurrence.id,
        conversationId: saved.data.id, participantCount: ids.length }));
      return json({ data: { ...detail, draft: String(pulse.occurrence.group_message_snapshot ?? "") }, correlationId }, 200, correlationId);
    }
    const { data: conversation, error } = await db.from(
      "together_conversations",
    ).insert({
      user_id: user.id,
      continuity_id: continuity.id,
      character_instance_id: ids[0],
      kind: "group",
      group_world_id: groupWorldId,
      title,
      metadata: {
        groupSettings: { responseMode: "automatic", energy: "balanced", notificationMode: "all" },
        groupWorldId,
        groupCreateRequestId: input.requestId,
        ...(sceneId ? { createdFromSceneId: sceneId } : {}),
      },
    }).select("*").single();
    if (error || !conversation) {
      if(isActiveConversationLimitDatabaseError(error))throw activeConversationLimitError(subscription.capabilities);
      throw new AppError(
        "INTERNAL_ERROR",
        "The group could not be created.",
        500,
        true,
      );
    }
    const { error: participantError } = await db.from(
      "together_conversation_participants",
    ).insert(ids.map((characterInstanceId, index) => ({
      user_id: user.id,
      continuity_id: continuity.id,
      conversation_id: conversation.id,
      character_instance_id: characterInstanceId,
      role: index === 0 ? "owner_companion" : "member",
      added_by: addedBy,
      witnessed_from_sequence: 1,
      metadata: sceneId ? { seedSceneId: sceneId } : {},
    })));
    if (participantError) {
      await db.from("together_conversations").delete().eq(
        "id",
        conversation.id,
      );
      throw new AppError(
        "INTERNAL_ERROR",
        "The group roster could not be created.",
        500,
        true,
      );
    }
    await track(
      db,
      user.id,
      sceneId ? "group_from_shared_scene_created" : "group_created",
      { conversationId: conversation.id, participantCount: ids.length },
    );
    return json(
      {
        data: await groupDetail(db, user.id, continuity.id, conversation,true,60,undefined,security),
        correlationId,
      },
      201,
      correlationId,
    );
  }
  if (input.action === "list") {
    const { data: groups, error } = await db.from("together_conversations")
      .select("*").eq("user_id", user.id).eq("continuity_id", continuity.id).eq(
        "kind",
        "group",
      ).is("archived_at", null).order("last_message_at", {
        ascending: false,
        nullsFirst: false,
      });
    if (error) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Groups could not be loaded.",
        500,
        true,
      );
    }
    const groupIds = (groups ?? []).map((group: any) => String(group.id));
    const { data: participantRows, error: participantError } = groupIds.length
      ? await db.from("together_conversation_participants").select(
        "*,together_character_instances(*,together_character_templates(*),together_character_versions(portrait_asset_key,visual_identity,personality_config,communication_style,boundaries))",
      ).eq("user_id", user.id).eq("continuity_id", continuity.id).in(
        "conversation_id",
        groupIds,
      ).is("left_at", null).order("joined_at")
      : { data: [], error: null };
    if (participantError) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Group rosters could not be loaded.",
        500,
        true,
      );
    }
    const participantsByConversation = new Map<string, any[]>();
    for (const participant of participantRows ?? []) {
      const key = String(participant.conversation_id);
      participantsByConversation.set(key, [
        ...(participantsByConversation.get(key) ?? []),
        participant,
      ]);
    }
    const details = await Promise.all(
      (groups ?? []).map((group: any) =>
        groupDetail(
          db,
          user.id,
          continuity.id,
          group,
          false,
          60,
          participantsByConversation.get(String(group.id)) ?? [],
          security,
        )
      ),
    );
    return json(
      { data: { groups: details }, correlationId },
      200,
      correlationId,
    );
  }
  if (input.action === "fresh") {
    const { data: existingFresh } = await db.from("together_conversations")
      .select("*").eq("user_id", user.id).eq("continuity_id", continuity.id)
      .eq("kind", "group").contains("metadata", {
        groupCreateRequestId: input.requestId,
        freshFromConversationId: input.conversationId,
      }).is("archived_at", null).maybeSingle();
    if (existingFresh) {
      return json({
        data: await groupDetail(db, user.id, continuity.id, existingFresh,true,60,undefined,security),
        correlationId,
      }, 200, correlationId);
    }
  }
  const conversation = await requireOwnedGroupConversation(db, {
    userId: user.id,
    continuityId: continuity.id,
    conversationId: input.conversationId,
  });
  if (input.action === "quick_actions") {
    const metadata = (conversation.metadata ?? {}) as Record<string, unknown>;
    const { data, error } = await db.from('together_conversations').update({ metadata: { ...metadata, chatQuickActions: input.quickActions, chatQuickActionsVersion: 2 } }).eq('id', conversation.id).eq('user_id', user.id).eq('continuity_id', continuity.id).select('id').single();
    if (error || !data) throw new AppError('INTERNAL_ERROR', 'Message shortcuts could not be saved.', 500, true);
    return json({ data: { quickActions: input.quickActions }, correlationId }, 200, correlationId);
  }
  if (input.action === "read") {
    const readAt = new Date().toISOString();
    const { error } = await db.from("together_conversations")
      .update({ last_read_at: readAt })
      .eq("id", conversation.id).eq("user_id", user.id).eq("continuity_id", continuity.id);
    if (error) throw new AppError("INTERNAL_ERROR", "Group read state could not be saved.", 500, true);
    return json({ data: { last_read_at: readAt }, correlationId }, 200, correlationId);
  }
  if (input.action === "detail") {
    let responseConversation = conversation;
    if (input.markRead) {
      const { data, error } = await db.from("together_conversations")
        .update({ last_read_at: new Date().toISOString() })
        .eq("id", conversation.id).eq("user_id", user.id).eq("continuity_id", continuity.id)
        .select("*").single();
      if (error || !data) throw new AppError("INTERNAL_ERROR", "Group read state could not be saved.", 500, true);
      responseConversation = data;
    }
    const detail = await groupDetail(
      db, user.id, continuity.id, responseConversation, true, input.messageLimit,
      undefined, security,
    );
    const adultTextAuthorized=await privateTextProjectionAuthorizedForConversation({db,userId:user.id,continuityId:continuity.id,conversation:responseConversation,access:adultAccess});
    return json(
      {
        data: { ...detail, conversation: projectGroupConversation(responseConversation,adultTextAuthorized) },
        correlationId,
      },
      200,
      correlationId,
    );
  }
  if (input.action === "messages") {
    return json({
      data: await groupMessagePage(db, user.id, continuity.id, conversation, input.limit, input.beforeSequence, input.before,security),
      correlationId,
    }, 200, correlationId);
  }
  if (input.action === "changes") {
    return json({ data: await groupChanges(db, user.id, continuity.id, conversation, input.since,security), correlationId }, 200, correlationId);
  }
  if (input.action === "fresh") {
    await enforceRateLimit(db, user.id, "together_group_fresh", 12, 3600);
    const { data: fresh, error } = await db.rpc(
      "kivelle_start_fresh_group_conversation",
      {
        p_user_id: user.id,
        p_conversation_id: conversation.id,
        p_request_id: input.requestId,
      },
    );
    if (error || !fresh) {
      if (isActiveConversationLimitDatabaseError(error)) {
        throw activeConversationLimitError(subscription.capabilities);
      }
      if (String(error?.message ?? "").includes("GROUP_FRESH_ROSTER_TOO_SMALL")) {
        throw new AppError(
          "CONFLICT",
          "This group no longer has enough active companions to start fresh.",
          409,
          true,
        );
      }
      if (String(error?.message ?? "").includes("GROUP_FRESH_SOURCE_CHANGED")) {
        throw new AppError(
          "CONFLICT",
          "This group changed while the fresh chat was being created.",
          409,
          true,
        );
      }
      throw new AppError(
        "INTERNAL_ERROR",
        "A fresh group chat could not be created.",
        500,
        true,
      );
    }
    await track(db, user.id, "group_fresh_chat_started", {
      conversationId: fresh.id,
      previousConversationId: conversation.id,
    });
    return json({
      data: await groupDetail(db, user.id, continuity.id, fresh,true,60,undefined,security),
      correlationId,
    }, 201, correlationId);
  }
  if (input.action === "set_favorite") {
    const metadata = {
      ...(conversation.metadata ?? {}),
      favorite: input.favorite,
    };
    const { data, error } = await db.from("together_conversations").update({
      metadata,
      updated_at: new Date().toISOString(),
    }).eq("id", conversation.id).eq("user_id", user.id).select("*").single();
    if (error || !data) {
      throw new AppError(
        "INTERNAL_ERROR",
        "That favorite could not be saved.",
        500,
        true,
      );
    }
    await track(db, user.id, "group_favorite_updated", {
      conversationId: conversation.id,
      favorite: input.favorite,
    });
    return json({
      data: await groupDetail(db, user.id, continuity.id, data,true,60,undefined,security),
      correlationId,
    }, 200, correlationId);
  }
  if (input.action === "rename") {
    const { data } = await db.from("together_conversations").update({
      title: input.title,
      updated_at: new Date().toISOString(),
    }).eq("id", conversation.id).eq("user_id", user.id).select("*").single();
    return json(
      {
        data: await groupDetail(
          db,
          user.id,
          continuity.id,
          data ?? conversation,
          true,60,undefined,security,
        ),
        correlationId,
      },
      200,
      correlationId,
    );
  }
  if (input.action === "settings") {
    const currentMetadata = conversation.metadata &&
        typeof conversation.metadata === "object" &&
        !Array.isArray(conversation.metadata)
      ? conversation.metadata as Record<string, unknown>
      : {};
    const veniceTestModel = await validateChatTestSetting(db,user.id,conversation.user_id,input.veniceTestModel);
    const storedPreferences = currentMetadata.chatPreferences;
    const currentPreferences = storedPreferences &&
        typeof storedPreferences === "object" &&
        !Array.isArray(storedPreferences)
      ? storedPreferences as Record<string, unknown>
      : {};
    if(input.contextPreference&&input.contextPreference!=='included'&&subscription.tier==='free')throw new AppError('PLAN_LIMIT_REACHED','Expanded context is available with Kivelle+ or Max.',403);
    const requestedReasoning=normalizeReasoningPreference(input.reasoningPreference);
    if(input.reasoningPreference!==undefined&&!reasoningPreferenceAllowedForTier(requestedReasoning,subscription.tier))throw new AppError('PLAN_LIMIT_REACHED',requestedReasoning==='high'?'Deep reasoning is available with Kivelle Max.':'Thoughtful reasoning is available with Kivelle+ or Max.',403,false);
    const responseStyle = input.responseStyle ??
      (currentPreferences.responseStyle === "paragraph" ? "paragraph" : "texting");
    const textSize = input.textSize ??
      (["small", "medium", "large"].includes(String(currentPreferences.textSize))
        ? String(currentPreferences.textSize) as "small" | "medium" | "large"
        : "medium");
    const chatLanguage = input.chatLanguage ??
      (chatLanguagePreferences.includes(currentPreferences.chatLanguage as never)
        ? currentPreferences.chatLanguage as typeof chatLanguagePreferences[number]
        : "en");
    const storedMode=typeof currentPreferences.contentMode==='string'?currentPreferences.contentMode:'mature';
    const requestedMode=input.contentMode??storedMode;
    let contentMode=requestedMode==='standard'||requestedMode==='romance'||requestedMode==='mature'?requestedMode:'mature';
    if(requestedMode==='explicit'){
      if(!adultAccess.adult_eligibility.allowed)throw new AppError('FORBIDDEN','Confirm your age before changing this private conversation boundary.',403,false);
      const participants=await activeGroupParticipants(db,{userId:user.id,continuityId:continuity.id,conversationId:conversation.id});
      if(!participants.length||participants.some((participant)=>characterAdultStatusFromGroupParticipant(participant).ageStatus!=='confirmed_adult'))throw new AppError('FORBIDDEN','This group is not eligible for adult content.',403,false);
      contentMode='explicit';
    }
    const chatPreferences: Record<string, unknown> = {
      ...currentPreferences,
      ...(veniceTestModel!==undefined?{veniceTestModel}:{}),
      responseStyle,
      textSize,
      contentMode,
      chatLanguage,
      contextPreference:normalizeContextPreference(input.contextPreference??currentPreferences.contextPreference),
      chatDynamism:normalizeChatDynamism(input.chatDynamism??currentPreferences.chatDynamism),
      reasoningPreference:reconcileReasoningPreferenceForTier(input.reasoningPreference??currentPreferences.reasoningPreference,subscription.tier),
      userBubbleColor:normalizeChatBubbleColor(input.userBubbleColor??currentPreferences.userBubbleColor),
      companionBubbleColor:normalizeChatBubbleColor(input.companionBubbleColor??currentPreferences.companionBubbleColor),
    };
    chatPreferences.contextCostActivationId=contextCostActivation(currentPreferences,chatPreferences.contextPreference,()=>crypto.randomUUID());
    const metadata = {
      ...currentMetadata,
      chatPreferences,
      groupSettings: {
        responseMode: input.responseMode,
        energy: input.energy,
        notificationMode: input.notificationMode ?? normalizeGroupSettings(currentMetadata).notificationMode,
      },
    };
    const { data, error } = await db.from("together_conversations").update({
      title: input.title === undefined ? conversation.title : input.title,
      metadata,
      updated_at: new Date().toISOString(),
    }).eq("id", conversation.id).eq("user_id", user.id).select("*").single();
    if (error || !data) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Group chat settings could not be saved.",
        500,
        true,
      );
    }
    await track(db, user.id, "group_chat_settings_updated", {
      conversationId: conversation.id,
      responseStyle,
      textSize,
      chatLanguage,
      contentMode,
      chatDynamism:chatPreferences.chatDynamism,
      reasoningPreference:chatPreferences.reasoningPreference,
      responseMode: input.responseMode,
      energy: input.energy,
      notificationMode: input.notificationMode ?? normalizeGroupSettings(currentMetadata).notificationMode,
    });
    const previousDynamism=normalizeChatDynamism(currentPreferences.chatDynamism),previousReasoning=normalizeReasoningPreference(currentPreferences.reasoningPreference);
    if(previousDynamism!==chatPreferences.chatDynamism)await track(db,user.id,'chat_dynamism_changed',{conversationId:conversation.id,conversationMode:'group',previousValue:previousDynamism,nextValue:chatPreferences.chatDynamism});
    if(previousReasoning!==chatPreferences.reasoningPreference)await track(db,user.id,'reasoning_preference_changed',{conversationId:conversation.id,conversationMode:'group',previousValue:previousReasoning,nextValue:chatPreferences.reasoningPreference});
    return json(
      {
        data: await groupDetail(
          db,
          user.id,
          continuity.id,
          data ?? { ...conversation, metadata },
          true,60,undefined,security,
        ),
        correlationId,
      },
      200,
      correlationId,
    );
  }
  if (input.action === "cancel_turn") {
    await enforceRateLimit(db, user.id, "together_group_cancel_turn", 120, 3600);
    const now = new Date().toISOString();
    const { data: cancelled, error } = await db.from("together_dialogue_turns")
      .update({
        state: "cancelled",
        cancelled_at: now,
        version: 1000000,
        updated_at: now,
      })
      .eq("user_id", user.id)
      .eq("conversation_id", conversation.id)
      .in("state", ["planning", "generating"])
      .select("id,created_at");
    if (error) {
      throw new AppError(
        "INTERNAL_ERROR",
        "The group reply could not be stopped.",
        500,
        true,
      );
    }
    await track(db, user.id, "group_turn_cancelled_by_user", {
      conversationId: conversation.id,
      turnCount: cancelled?.length ?? 0,
      oldestTurnAgeMs: (cancelled ?? []).reduce((maximum, turn) => {
        const started = new Date(String(turn.created_at ?? now)).getTime();
        return Math.max(maximum, Math.max(0, Date.now() - started));
      }, 0),
    });
    return json({
      data: { cancelled: (cancelled?.length ?? 0) > 0 },
      correlationId,
    }, 200, correlationId);
  }
  if (input.action === "add_participant") {
    const roster = await activeGroupParticipants(db, {
      userId: user.id,
      continuityId: continuity.id,
      conversationId: conversation.id,
    });
    if (roster.length >= 5) {
      throw new AppError(
        "VALIDATION_FAILED",
        "A group can include up to 5 companions.",
        400,
      );
    }
    if (
      roster.some((row) =>
        String(row.character_instance_id) === input.characterInstanceId
      )
    ) {
      throw new AppError(
        "CONFLICT",
        "That companion is already in this group.",
        409,
      );
    }
    const [candidate] = await eligibleGroupInstances(
      db,
      user.id,
      continuity.id,
      [
        input.characterInstanceId,
      ],
    );
    if (!candidate) {
      throw new AppError(
        "FORBIDDEN",
        "Only a companion you have met in this Life can join.",
        403,
      );
    }
    const rosterInstances = roster.map((participant) =>
      participant.together_character_instances
    );
    const rosterWorldId = String(conversation.group_world_id ?? "") ||
      await requireCommonResidentWorld(db, rosterInstances);
    const candidateWorldId = await requireCommonResidentWorld(db, [candidate]);
    if (candidateWorldId !== rosterWorldId) {
      throw new AppError(
        "VALIDATION_FAILED",
        "Group companions must belong to the same world.",
        400,
      );
    }
    const now = new Date().toISOString();
    const { error } = await db.from("together_conversation_participants")
      .insert({
        user_id: user.id,
        continuity_id: continuity.id,
        conversation_id: conversation.id,
        character_instance_id: input.characterInstanceId,
        role: "member",
        added_by: "user",
        joined_at: now,
        witnessed_from_sequence: Number(conversation.message_sequence ?? 0) + 1,
        metadata: { joinedAfterCreation: true },
      });
    if (error) {
      throw new AppError(
        "INTERNAL_ERROR",
        "That companion could not be added.",
        500,
        true,
      );
    }
    await track(db, user.id, "group_character_added", {
      conversationId: conversation.id,
      characterInstanceId: input.characterInstanceId,
      participantCount: roster.length + 1,
    });
    return json(
      {
        data: await groupDetail(db, user.id, continuity.id, conversation,true,60,undefined,security),
        correlationId,
      },
      200,
      correlationId,
    );
  }
  if (input.action === "remove_participant") {
    const roster = await activeGroupParticipants(db, {
      userId: user.id,
      continuityId: continuity.id,
      conversationId: conversation.id,
    });
    if (roster.length <= 2) {
      throw new AppError(
        "VALIDATION_FAILED",
        "A group needs at least 2 companions.",
        400,
      );
    }
    const {data:currentPlans,error:planLookupError}=await db.from("together_shared_plans")
      .select("id,title,status,starts_at,participant_instance_ids")
      .eq("user_id",user.id).eq("continuity_id",continuity.id)
      .eq("source_conversation_id",conversation.id)
      .in("status",["proposed","scheduled","active"])
      .contains("participant_instance_ids",[input.characterInstanceId]);
    if(planLookupError)throw new AppError("INTERNAL_ERROR","Current group plans could not be checked.",500,true);
    const blockingPlan=groupPlanBlockingParticipantRemoval(currentPlans??[],input.characterInstanceId);
    if(blockingPlan)throw new AppError("CONFLICT",`${blockingPlan.title} still includes this companion. End or cancel that plan first.`,409,true);
    const now = new Date().toISOString();
    const { data } = await db.from("together_conversation_participants").update(
      {
        left_at: now,
        witnessed_to_sequence: Number(conversation.message_sequence ?? 0),
        updated_at: now,
      },
    ).eq("conversation_id", conversation.id).eq(
      "character_instance_id",
      input.characterInstanceId,
    ).is("left_at", null).select("id").maybeSingle();
    if (!data) {
      throw new AppError(
        "NOT_FOUND",
        "That companion is not in this group.",
        404,
      );
    }
    await db.from("together_dialogue_turns").update({
      state: "cancelled",
      cancelled_at: now,
      version: 1000000,
      updated_at: now,
    }).eq("conversation_id", conversation.id).in("state", [
      "planning",
      "generating",
    ]).contains("planned_actions", [{
      characterInstanceId: input.characterInstanceId,
    }]);
    await track(db, user.id, "group_character_removed", {
      conversationId: conversation.id,
      characterInstanceId: input.characterInstanceId,
      participantCount: roster.length - 1,
    });
    return json(
      {
        data: await groupDetail(db, user.id, continuity.id, conversation,true,60,undefined,security),
        correlationId,
      },
      200,
      correlationId,
    );
  }
  const {data:currentPlans,error:currentPlanError}=await db.from("together_shared_plans")
    .select("id,title,status,starts_at,participant_instance_ids")
    .eq("user_id",user.id).eq("continuity_id",continuity.id)
    .eq("source_conversation_id",conversation.id)
    .in("status",["proposed","scheduled","active"]);
  if(currentPlanError)throw new AppError("INTERNAL_ERROR","Current group plans could not be checked.",500,true);
  const blockingArchivePlan=currentGroupPlan(currentPlans??[]);
  if(blockingArchivePlan)throw new AppError("CONFLICT",`${blockingArchivePlan.title} is still current. End or cancel it before archiving this group.`,409,true);
  const archive = conversationArchiveFields(new Date());
  const [archiveResult] = await Promise.all([
    db.from("together_conversations").update({
      ...archive,
      updated_at: archive.archived_at,
    }).eq("id", conversation.id).eq("user_id", user.id).is("archived_at", null).select("*").maybeSingle(),
    db.from("together_dialogue_turns").update({
      state: "cancelled",
      cancelled_at: archive.archived_at,
      updated_at: archive.archived_at,
    }).eq("conversation_id", conversation.id).in("state", [
      "planning",
      "generating",
    ]),
  ]);
  if (archiveResult.error || !archiveResult.data) throw new AppError("CONFLICT", "This group is already archived.", 409);
  await track(db,user.id,"conversation_archived",{conversationId:conversation.id,kind:"group",restoreUntil:archive.restore_until});
  return json({ data: { archived: true, conversation: projectGroupConversation(archiveResult.data,false) }, correlationId }, 200, correlationId);
});

async function requireCommonResidentWorld(db: any, instances: any[]) {
  const versionIds = [
    ...new Set(
      instances.map((instance) => String(instance.character_version_id ?? ""))
        .filter(Boolean),
    ),
  ];
  if (versionIds.length !== instances.length) {
    throw new AppError(
      "VALIDATION_FAILED",
      "Every group companion needs a canonical home world.",
      400,
    );
  }
  const { data, error } = await db.from("together_character_world_presence")
    .select("character_version_id,world_id").in(
      "character_version_id",
      versionIds,
    ).eq("presence_type", "resident");
  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Companion worlds could not be verified.",
      500,
      true,
    );
  }
  const worldsByVersion = new Map<string, string[]>();
  for (const row of data ?? []) {
    const versionId = String(row.character_version_id);
    worldsByVersion.set(versionId, [
      ...(worldsByVersion.get(versionId) ?? []),
      String(row.world_id),
    ]);
  }
  const residentWorldIds = instances.map((instance) => {
    const worlds = worldsByVersion.get(String(instance.character_version_id)) ??
      [];
    return worlds.length === 1 ? worlds[0] : null;
  });
  const worldId = commonGroupWorldId(residentWorldIds);
  if (!worldId) {
    throw new AppError(
      "VALIDATION_FAILED",
      "Group companions must belong to the same world.",
      400,
    );
  }
  return worldId;
}
async function groupDetail(
  db: any,
  userId: string,
  continuityId: string,
  conversation: any,
  includeTimeline = true,
  messageLimit = 60,
  participantRows?: any[],
  security?:{request:Request;access:AdultAccessContext;userId:string},
) {
  const syncedAt = new Date().toISOString();
  const participantsPromise = participantRows
    ? Promise.resolve(participantRows)
    : activeGroupParticipants(db, {
      userId,
      continuityId,
      conversationId: String(conversation.id),
    });
  const participants = await participantsPromise;
  const adultTextAuthorized=security?await privateTextProjectionAuthorizedForConversation({db,userId,continuityId,conversation,access:security.access}):false;
  const timelinePromise = includeTimeline
    ? Promise.all([
      groupMessagePage(db, userId, continuityId, conversation, messageLimit,undefined,undefined,security,adultTextAuthorized),
      db.from("together_generated_media").select("*").eq("conversation_id", conversation.id).in("status", ["queued", "generating"]).in("content_level", security?.access.authorized_web_adult?["standard","romance","suggestive","mature","explicit"]:["standard", "romance"]).order("created_at", { ascending: false }).limit(20),
      db.from("together_media_offers").select("*").eq("conversation_id", conversation.id).in("status", ["pending", "accepted", "failed"]).in("content_level", security?.access.authorized_web_adult?["standard","romance","suggestive","mature","explicit"]:["standard", "romance"]).order("created_at", { ascending: false }).limit(20),
      db.from("together_shared_plans").select(
        "*,together_locations(id,name,slug),together_plan_attendance(*),together_plan_participant_responses(*)",
      ).eq("source_conversation_id", conversation.id).eq("user_id", userId)
        .eq("continuity_id", continuityId).order("starts_at", {
          ascending: false,
          nullsFirst: false,
        }).limit(100),
      db.from("together_conversation_actions").select("*").eq(
        "conversation_id",
        conversation.id,
      ).eq("user_id", userId).eq("continuity_id", continuityId).eq(
        "status",
        "pending",
      ).order("created_at").limit(40),
      db.from("together_conversation_events").select("*").eq(
        "conversation_id",
        conversation.id,
      ).eq("user_id", userId).order("created_at", { ascending: false }).limit(120),
    ])
    : null;
  let messages: any[] = [],
    reactions: any[] = [],
    generatedMedia: any[] = [],
    mediaOffers: any[] = [],
    sharedPlans: any[] = [],
    conversationActions: any[] = [],
    conversationEvents: any[] = [],
    hasMoreMessages = false;
  if (includeTimeline) {
    const [page, activeMediaResult, activeOfferResult, planResult, actionResult, eventResult] = await timelinePromise!;
    const failed = [activeMediaResult, activeOfferResult, planResult, actionResult, eventResult]
      .find((result: any) => result.error);
    if (failed?.error) {
      throw new AppError("INTERNAL_ERROR", "Group details could not be loaded.", 500, true);
    }
    messages = page.messages;
    reactions = page.reactions;
    generatedMedia = mergeRows(page.generatedMedia, activeMediaResult.data ?? []);
    mediaOffers = mergeRows(page.mediaOffers, activeOfferResult.data ?? []);
    hasMoreMessages = page.hasMore;
    sharedPlans = (planResult.data ?? []).map(decorateGroupPlan);
    conversationActions = actionResult.data ?? [];
    conversationEvents = [...(eventResult.data ?? [])].reverse();
  }
  return {
    conversation:security?.access.client_surface === 'ios' ? projectIosStoreConversation(conversation) : projectGroupConversation(conversation,adultTextAuthorized),
    participants,
    messages,
    reactions,
    generatedMedia: security?.access.client_surface === 'ios' ? [] : generatedMedia,
    mediaOffers: security?.access.client_surface === 'ios' ? [] : mediaOffers,
    sharedPlans,
    conversationActions,
    conversationEvents,
    settings: normalizeGroupSettings(conversation.metadata),
    hasMoreMessages,
    syncedAt,
  };
}

async function groupMessagePage(
  db: any,
  userId: string,
  continuityId: string,
  conversation: any,
  limit: number,
  beforeSequence?: number,
  before?: string,
  security?:{request:Request;access:AdultAccessContext;userId:string},
  precomputedAdultTextAuthorized?:boolean,
) {
  const conversationId=String(conversation.id);
  const adultTextAuthorized=precomputedAdultTextAuthorized??(security?await privateTextProjectionAuthorizedForConversation({db,userId,continuityId,conversation,access:security.access}):false);
  let query = db.from("together_messages")
    .select("*,together_conversation_attachments(*)")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("conversation_sequence", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (beforeSequence !== undefined) query = query.lt("conversation_sequence", beforeSequence);
  else if (before) query = query.lt("created_at", before);
  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR", "Group messages could not be loaded.", 500, true);
  const rows = data ?? [],projected=projectConversationRows(rows as Record<string,unknown>[],{authorizedWebAdult:security?.access.authorized_web_adult===true,authorizedPrivateAdultText:adultTextAuthorized,iosStore:security?.access.client_surface==='ios'}), hasMore = rows.length > limit||projected.length>limit, messages = [...projected.slice(0, limit)].reverse(), ids = messages.filter((message:any)=>!String(message.id).startsWith('bridge-')).map((message: any) => String(message.id));
  const [reactionResult, mediaResult, offerResult] = ids.length
    ? await Promise.all([
      db.from("together_message_reactions").select("*").eq("conversation_id", conversationId).in("message_id", ids).order("created_at"),
      db.from("together_generated_media").select("*").eq("user_id", userId).eq("conversation_id", conversationId).in("message_id", ids).in("content_level", security?.access.authorized_web_adult?["standard","romance","suggestive","mature","explicit"]:["standard", "romance"]).order("created_at"),
      db.from("together_media_offers").select("*").eq("user_id", userId).eq("conversation_id", conversationId).in("message_id", ids).in("content_level", security?.access.authorized_web_adult?["standard","romance","suggestive","mature","explicit"]:["standard", "romance"]).order("created_at"),
    ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  const failed = [reactionResult, mediaResult, offerResult].find((result: any) => result.error);
  if (failed?.error) throw new AppError("INTERNAL_ERROR", "Group message details could not be loaded.", 500, true);
  const signed = await signGroupAssets(db, messages, mediaResult.data ?? [],security);
  return { messages: signed.messages, reactions: reactionResult.data ?? [], generatedMedia: security?.access.client_surface === 'ios' ? [] : signed.media, mediaOffers: security?.access.client_surface === 'ios' ? [] : offerResult.data ?? [], hasMore };
}

async function groupChanges(db: any, userId: string, continuityId: string, conversation: any, since: string,security?:{request:Request;access:AdultAccessContext;userId:string}) {
  const syncedAt = new Date().toISOString();
  const adultTextAuthorized=security?await privateTextProjectionAuthorizedForConversation({db,userId,continuityId,conversation,access:security.access}):false;
  const [messageResult, reactionResult, mediaResult, offerResult, planResult, actionResult, eventResult, conversationResult] = await Promise.all([
    db.from("together_messages").select("*,together_conversation_attachments(*)").eq("user_id", userId).eq("conversation_id", conversation.id).or(`created_at.gt.${since},revised_at.gt.${since}`).order("created_at").limit(80),
    db.from("together_message_reactions").select("*").eq("conversation_id", conversation.id).gt("created_at", since).order("created_at").limit(100),
    db.from("together_generated_media").select("*").eq("user_id", userId).eq("conversation_id", conversation.id).in("content_level", security?.access.authorized_web_adult?["standard","romance","suggestive","mature","explicit"]:["standard", "romance"]).gt("updated_at", since).order("updated_at").limit(40),
    db.from("together_media_offers").select("*").eq("user_id", userId).eq("conversation_id", conversation.id).in("content_level", security?.access.authorized_web_adult?["standard","romance","suggestive","mature","explicit"]:["standard", "romance"]).gt("updated_at", since).order("updated_at").limit(40),
    db.from("together_shared_plans").select("*,together_locations(id,name,slug),together_plan_attendance(*),together_plan_participant_responses(*)").eq("source_conversation_id", conversation.id).eq("user_id", userId).eq("continuity_id", continuityId).gt("updated_at", since).order("updated_at").limit(40),
    db.from("together_conversation_actions").select("*").eq("conversation_id", conversation.id).eq("user_id", userId).eq("continuity_id", continuityId).gt("updated_at", since).order("updated_at").limit(40),
    db.from("together_conversation_events").select("*").eq("conversation_id", conversation.id).eq("user_id", userId).gt("created_at", since).order("created_at").limit(80),
    db.from("together_conversations").select("*").eq("id", conversation.id).eq("user_id", userId).maybeSingle(),
  ]);
  const failed = [messageResult, reactionResult, mediaResult, offerResult, planResult, actionResult, eventResult, conversationResult].find((result: any) => result.error);
  if (failed?.error) throw new AppError("INTERNAL_ERROR", "The group could not catch up.", 500, true);
  const projected=projectConversationRows(messageResult.data??[],{authorizedWebAdult:security?.access.authorized_web_adult===true,authorizedPrivateAdultText:adultTextAuthorized,iosStore:security?.access.client_surface==='ios'});
  const signed = await signGroupAssets(db, projected, mediaResult.data ?? [],security);
  const reactions=await projectReactions(db,reactionResult.data??[],adultTextAuthorized);
  return { conversation: projectGroupConversation(conversationResult.data ?? conversation,adultTextAuthorized), messages: signed.messages, reactions, generatedMedia: security?.access.client_surface === 'ios' ? [] : signed.media, mediaOffers: security?.access.client_surface === 'ios' ? [] : offerResult.data ?? [], sharedPlans: (planResult.data ?? []).map(decorateGroupPlan), conversationActions: actionResult.data ?? [], conversationEvents: eventResult.data ?? [], syncedAt };
}

function decorateGroupPlan(plan: any) {
  const attendance = plan.together_plan_attendance ?? [];
  return { ...plan, participant_responses: plan.together_plan_participant_responses ?? [], attendance: { user: attendance.find((row: any) => row.participant_type === "user") ?? null, character: attendance.find((row: any) => row.participant_type === "character" && String(row.character_instance_id) === String(plan.character_instance_id)) ?? null } };
}
function mergeRows<T extends { id: string }>(left: T[], right: T[]) { const values = new Map(left.map((item) => [item.id, item])); for (const item of right) values.set(item.id, item); return [...values.values()]; }
async function signGroupAssets(db: any, messages: any[], media: any[],security?:{request:Request;access:AdultAccessContext;userId:string}) {
  const signedMessages=await signProjectedAttachments(db,messages,security?.access.authorized_web_adult===true,security);
  const safeMedia=media.filter((item:any)=>security?.access.authorized_web_adult||(item.visibility_scope==='all'&&['safe','suggestive'].includes(String(item.content_rating))));
  const paths=safeMedia.filter((item:any)=>item.status==='ready'&&item.storage_path&&(item.visibility_scope??'all')==='all').map((item:any)=>String(item.storage_path));
  const[{data:signed},previews]=await Promise.all([paths.length?db.storage.from('together-user-media').createSignedUrls([...new Set(paths)],900):Promise.resolve({data:[]}),signImagePreviews(db,safeMedia)]);
  const byPath=new Map((signed??[]).map((item:any)=>[String(item.path),item.signedUrl]));
  const signedMedia=await Promise.all(safeMedia.map(async(item:any)=>{const restricted=item.visibility_scope==='web_adult'||item.content_rating==='explicit';const signed_url=restricted&&security?await issueAdultAssetUrl({request:security.request,db,access:security.access,userId:security.userId,generatedMediaId:String(item.id)}):byPath.get(String(item.storage_path??''))??null;const clean={...item,signed_url,preview_url:imagePreviewUrl(item,signed_url as string|null,previews)};delete clean.storage_path;if(!security?.access.authorized_web_adult){delete clean.prompt;delete clean.provider_metadata;}return clean;}));
  return { messages:signedMessages, media:signedMedia };
}

async function projectReactions(db:any,reactions:any[],authorized:boolean){if(authorized||!reactions.length)return reactions;const ids=[...new Set(reactions.map((reaction:any)=>String(reaction.message_id??'')).filter(Boolean))];if(!ids.length)return[];const{data}=await db.from('together_messages').select('id').in('id',ids).eq('visibility_scope','all').in('content_rating',['safe','suggestive']);const visible=new Set((data??[]).map((message:any)=>String(message.id)));return reactions.filter((reaction:any)=>visible.has(String(reaction.message_id)));}
function projectGroupConversation(conversation:any,authorized:boolean){const safe={...conversation},canonical=safe.canonical_context&&typeof safe.canonical_context==='object'?safe.canonical_context:{},projected=safe.safe_context&&typeof safe.safe_context==='object'?safe.safe_context:{};safe.summary=authorized?String(canonical.summary??safe.summary??'')||null:String(projected.summary??'')||null;delete safe.canonical_context;delete safe.safe_context;return safe;}
import { iosStorePlaceTextAllowed } from '../../../packages/together-domain/src/ios-store-places.ts';
