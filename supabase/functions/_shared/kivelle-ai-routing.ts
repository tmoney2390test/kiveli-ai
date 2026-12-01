import { classifyDialogueContent, routeKivelleDialogue, type DialogueContentMode, type DialogueRoutingDecision, type NormalizedModerationResult } from '../../../packages/together-domain/src/index.ts';
import { adultRoutingCarryover, adultRoutingEvidence } from '../../../packages/together-domain/src/dialogue-routing-continuity.ts';

/** Replace only a route already authorized by the existing adult-text policy. */
export function useDeepSeekAdultModel(route:DialogueRoutingDecision):DialogueRoutingDecision{
  return route.provider==='xai'&&route.explicit&&route.adultEligible&&!route.hardBlocked
    ? {...route,provider:'wavespeed',adultModel:'deepseek/deepseek-v4-pro'} : route;
}

export function configuredDialogueProviders(){return{
  openai:Boolean(Deno.env.get('OPENAI_API_KEY')),
  xai:Boolean(Deno.env.get('XAI_API_KEY')),
  gemini:Boolean(Deno.env.get('GEMINI_API_KEY')),
  xaiEnabled:enabled('KIVELLE_XAI_ENABLED'),
  xaiExplicitEnabled:enabled('KIVELLE_XAI_EXPLICIT_ENABLED')&&privateAdultTextEnabled(),
};}

export function resolveDialogueRouting(input:{message:string;recentTurns?:Array<{role:string;content:string}>;routingHistory?:unknown[];requestedMode?:DialogueContentMode;ageVerified:boolean;adultAuthorized?:boolean;characterAge?:number|null;relationshipAllowsExplicit?:boolean;photoRequest?:boolean;photoAdultRequest?:boolean;photoSafetyBlocked?:boolean;adultAttachment?:boolean;continuationFromExplicit?:boolean;clientSurface?:string;moderation?:NormalizedModerationResult}):DialogueRoutingDecision{
  const iosStore = input.clientSurface === 'ios';
  const configured = configuredDialogueProviders();
  const requestedMode:DialogueContentMode=iosStore ? input.requestedMode === 'standard' ? 'standard' : 'romance' : input.adultAuthorized&&input.requestedMode==='explicit'?'explicit':input.requestedMode==='romance'?'romance':'mature';
  const freshClassification=classifyDialogueContent({message:input.message,requestedMode,moderation:input.moderation});
  // An attachment must never override a fresh safety block on its caption.
  const classification=freshClassification==='hard_block'?'hard_block':input.continuationFromExplicit&&input.adultAuthorized?'explicit_adult':input.adultAttachment&&input.adultAuthorized?'explicit_adult':classifyDialogueContent({message:input.message,recentTurns:input.recentTurns,requestedMode,moderation:input.moderation});
  // Continuing an assistant reply is an explicit user choice, but assistant prose
  // must not renew the rolling user-turn evidence window on its own.
  const evidenceClassification=input.continuationFromExplicit&&freshClassification!=='hard_block'?'standard':freshClassification==='hard_block'?'hard_block':input.adultAttachment&&input.adultAuthorized?'explicit_adult':freshClassification;
  const adultRouting=adultRoutingEvidence({message:input.continuationFromExplicit?'Continue.':input.message,classification:evidenceClassification,eligible:Boolean(input.adultAuthorized&&input.ageVerified&&requestedMode==='explicit'&&Number(input.characterAge)>=18&&input.relationshipAllowsExplicit!==false),photoRequest:input.photoRequest});
  const carryoverTurnsRemaining=input.photoRequest?0:adultRoutingCarryover(adultRouting,input.routingHistory);
  const adultRequest=classification==='adult_intimacy'||classification==='explicit_adult'||classification==='adult_suggestive'||classification==='fictional_violence'||carryoverTurnsRemaining>0;
  // PhotoGen owns adult-media authorization after the request is recognized.
  // Private-text rollout state must not turn an otherwise valid adult photo
  // request into a scripted consent/safety refusal before PhotoGen can apply
  // the website-session, subscription, character, and media feature gates.
  const routeAgeVerified=input.photoRequest
    ? input.ageVerified
    : adultRequest
    ? Boolean(input.adultAuthorized&&input.ageVerified)
    : input.ageVerified;
  return useDeepSeekAdultModel({...routeKivelleDialogue({classification,requestedMode,ageVerified:routeAgeVerified,characterAge:input.characterAge,relationshipAllowsExplicit:input.relationshipAllowsExplicit,photoRequest:input.photoRequest,photoAdultRequest:input.photoAdultRequest,photoSafetyBlocked:input.photoSafetyBlocked,adultContextCarryover:carryoverTurnsRemaining>0,fictionalViolenceToAdultProvider:input.clientSurface==='web'?true:input.clientSurface?false:undefined,providers:iosStore ? {...configured,xai:false,xaiEnabled:false,xaiExplicitEnabled:false} : configured}),adultRouting,carryoverTurnsRemaining});
}

function enabled(name:string):boolean{return Deno.env.get(name)?.trim().toLowerCase()==='true';}
function privateAdultTextEnabled():boolean{return Deno.env.get('KIVELLE_PRIVATE_ADULT_TEXT_MODE')?.trim().toLowerCase()==='on';}
