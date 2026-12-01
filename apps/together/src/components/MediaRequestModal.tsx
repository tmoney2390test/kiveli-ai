const isIosPortraitPicker = (platform: string): boolean => platform === 'ios';
import { createVideoSubmissionIdentity } from '../lib/mediaRequestTransport';
import { cachedVideoOptions } from '../lib/videoCatalog';
import { VideoCreateFooter } from './VideoCreateFooter';
import { videoCreateDisabledReason, videoPromptIdeas, VIDEO_ACCENT } from '../lib/videoCreator';
import { VideoSettingsControls, VideoLocationPicker } from './VideoSettingsControls';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, ImagePlus, Send, Sparkles, X } from 'lucide-react-native';
import { ONE_TAP_SELFIE_MESSAGE_PRESENTATION, type OneTapSelfieMessagePresentation } from '@together/domain/src/media';
import { createDirectVideo, enhanceVideoPrompt, getDirectVideoGenerationOptions } from '../lib/api';
import { customPhotoRequestText } from '../lib/photoRequestPresentation';
import { shouldLoadDirectVideoOptions } from '../lib/mediaRequestLoading';
import { mediaMomentTitle, selfiePhotoRequest, spicyUnavailableCopy, type MediaMomentMode } from '../lib/mediaMomentPicker';
import { directVideoLocationReady, selectedDirectVideoLocation } from '../lib/directVideoLocation';
import { createClientRequestId } from '../lib/requestId';
import { loadVideoSelection, normalizedVideoSelection, preferredVideoRouteId, saveVideoSelection, videoComparisonQuote, videoCreditCost } from '../lib/videoGeneration';
import { colors, radius } from '../theme';
import type { CharacterInstance, DirectVideoLocationSource, GeneratedMedia, VideoDurationSeconds, VideoGenerationOptions, VideoResolution, VideoRouteOption } from '../types';
import { CharacterAvatar } from './ui';
import { FrostedBackdrop, FrostedSurface } from './FrostedGlass';
import { VideoModelPicker } from './VideoModelPicker';
import { VideoPromptField } from './VideoPromptField';

type Props={
  visible:boolean;
  mode:MediaMomentMode;
  character:CharacterInstance;
  conversationId:string;
  onPhotoRequest:(request:string,options?:PhotoRequestOptions)=>void;
  photoSharingEntitled:boolean;
  onShareLibrary:()=>void;
  onTakePhoto?:()=>void;
  onPhotoSharingUpgrade:()=>void;
  onVideoCreated:(media:GeneratedMedia)=>void;
  onBuyCredits:()=>void;
  onClose:()=>void;
};

type PhotoRequestOptions={messagePresentation?:OneTapSelfieMessagePresentation};

export function MediaRequestModal({visible,mode,character,conversationId,onPhotoRequest,photoSharingEntitled,onShareLibrary,onTakePhoto,onPhotoSharingUpgrade,onVideoCreated,onBuyCredits,onClose}:Props){
  const Surface = mode === 'video' ? View : FrostedSurface;
  const {width}=useWindowDimensions(),insets=useSafeAreaInsets(),compact=width<620;
  const name=character.together_character_templates.name;
  const touched=useRef(false),standardSound=useRef(false);
  const videoSubmission=useRef(createVideoSubmissionIdentity(createClientRequestId));
  const videoSubmitting=useRef(false);
  const loadedVideoOptionsFor=useRef<string|null>(null);
  const[description,setDescription]=useState(''),[spicyUnlocked,setSpicyUnlocked]=useState(false),[options,setOptions]=useState<VideoGenerationOptions|null>(cachedVideoOptions),[loading,setLoading]=useState(false),[submitting,setSubmitting]=useState(false),[error,setError]=useState<string|null>(null),[retryKey,setRetryKey]=useState(0),[routeId,setRouteId]=useState('tier:standard'),[durationSeconds,setDurationSeconds]=useState<VideoDurationSeconds>(5),[resolution,setResolution]=useState<VideoResolution>('720p'),[sound,setSound]=useState(false),[aspectRatio,setAspectRatio]=useState<'9:16'|'16:9'>('9:16'),[locationSource,setLocationSource]=useState<DirectVideoLocationSource>('current'),[locationId,setLocationId]=useState('');
  useEffect(()=>{
    if(visible)return;
    touched.current=false;loadedVideoOptionsFor.current=null;setDescription('');setSpicyUnlocked(false);setOptions(cachedVideoOptions());setLoading(false);setError(null);
  },[visible]);
  useEffect(()=>{
    // Photo is the default action, so opening this sheet must not wait on the
    // comparatively expensive video catalog and reference validation request.
    if(!shouldLoadDirectVideoOptions({visible,mode,characterId:character.id,loadedCharacterId:loadedVideoOptionsFor.current}))return;
    let active=true;setOptions(cachedVideoOptions());setRouteId('tier:standard');setLocationSource('current');setLocationId('');setLoading(true);setError(null);
    void Promise.all([getDirectVideoGenerationOptions(character.id),loadVideoSelection()]).then(([value,stored])=>{if(!active)return;loadedVideoOptionsFor.current=character.id;setOptions(value);const selected=normalizedVideoSelection(value,stored);if(selected&&!touched.current){standardSound.current=Boolean(selected.standardSound);setRouteId(selected.routeId);setResolution(selected.resolution);setDurationSeconds(selected.duration);setSound(selected.sound);}else if(!touched.current){setRouteId(preferredVideoRouteId(value));}}).catch((cause)=>{if(active)setError(cause instanceof Error?cause.message:'Video options could not be loaded.');}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[character.id,mode,retryKey,visible]);
  useEffect(()=>{if(!visible||mode!=='video')return;let active=true;void loadVideoSelection().then(stored=>{if(!active||touched.current)return;const selected=normalizedVideoSelection(cachedVideoOptions(),stored);if(selected){standardSound.current=Boolean(selected.standardSound);setRouteId(selected.routeId);setResolution(selected.resolution);setDurationSeconds(selected.duration);setSound(selected.sound);}});return()=>{active=false;};},[visible,mode]);
  const route=useMemo(()=>options?.routes.find((item)=>item.id===routeId)??null,[options,routeId]);
  const selectRoute=(item:VideoRouteOption)=>{touched.current=true;const quote=videoComparisonQuote(item,{resolution,duration:durationSeconds,sound:standardSound.current});setRouteId(item.id);setResolution(quote.resolution);setDurationSeconds(quote.duration);setSound(quote.sound);};
  useEffect(()=>{if(!route)return;if(!route.allowedDurations.includes(durationSeconds))setDurationSeconds(route.durationSeconds);if(!route.supportedResolutions.includes(resolution))setResolution(route.resolution);if(['none','reference_only'].includes(route.audioMode)&&sound)setSound(false);if(route.audioMode==='always'&&!sound)setSound(true);},[durationSeconds,resolution,route,sound]);
  useEffect(()=>{if(visible&&route&&touched.current)void saveVideoSelection({routeId:route.id,resolution,duration:durationSeconds,sound,standardSound:standardSound.current});},[durationSeconds,resolution,route,sound]);
  const locationReady=directVideoLocationReady(options,locationSource,locationId);
  const balance=Number(options?.creditBalance??0),creditCost=route?videoCreditCost(route,durationSeconds,resolution,sound):0,insufficient=Boolean(options?.available&&route&&balance<creditCost),canCreate=Boolean(route&&description.trim().length>=2&&route.allowedDurations.includes(durationSeconds)&&route.supportedResolutions.includes(resolution)&&(!sound||!['none','reference_only'].includes(route.audioMode))&&Number.isFinite(creditCost)&&locationReady&&options?.available&&!loading&&!submitting&&!options?.activeVideo&&!insufficient);
  const disabledReason=videoCreateDisabledReason({submitting,loading,available:!!options?.available,activeVideo:!!options?.activeVideo,insufficient,locationReady,prompt:description,validSettings:!!route&&Number.isFinite(creditCost)});
  const ideas=videoPromptIdeas(character.together_character_templates,selectedDirectVideoLocation(options,locationSource,locationId)?.name);
  const submitPhoto=()=>{const request=customPhotoRequestText(description);if(!request)return;setDescription('');onPhotoRequest(request);};
  const submitVideo=async()=>{if(!canCreate||!route||videoSubmitting.current)return;videoSubmitting.current=true;setSubmitting(true);setError(null);const input={characterInstanceId:character.id,conversationId,settings:{model:route.id,sound,resolution,duration:durationSeconds,expectedCredits:creditCost},aspectRatio,locationSource,...(locationSource==='place'&&locationId?{locationId}:{}),requestText:description.trim()};try{const result=await createDirectVideo({...input,requestId:videoSubmission.current.requestId(input)});videoSubmission.current.clear();onVideoCreated(result.media);}catch(cause){setError(cause instanceof Error?cause.message:'The video could not be started.');}finally{videoSubmitting.current=false;setSubmitting(false);}};
  if (isIosPortraitPicker(Platform.OS)) return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <FrostedBackdrop intensity={34}/>
      <FrostedSurface style={styles.modal}>
        <Text style={styles.title}>Photo of {name}</Text>
        <Text style={styles.muted}>Request a portrait in everyday clothes for 10 Kivelli Credits.</Text>
        <Pressable accessibilityRole="button" style={styles.retryButton} onPress={() => onPhotoRequest('Take a portrait.')}>
          <Text style={styles.retryText}>Request portrait · 10 credits</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.cancel} onPress={onClose}><Text style={styles.cancelText}>Cancel</Text></Pressable>
      </FrostedSurface>
    </View>
  </Modal>;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <View accessibilityViewIsModal style={[styles.backdrop,compact&&styles.backdropCompact,{paddingBottom:compact?Math.max(8,insets.bottom):20}]}>
      <FrostedBackdrop intensity={34}/><Pressable accessibilityRole="button" accessibilityLabel="Close media options" style={StyleSheet.absoluteFill} onPress={onClose}/>
      <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':Platform.OS==='android'?'height':undefined} style={[styles.frame,mode==='video'&&videoStyles.frame,compact&&styles.frameCompact]}>
        <Surface style={[styles.modal,mode==='video'&&videoStyles.modal,compact&&styles.modalCompact]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close media options" onPress={onClose} style={styles.close}><X size={18} color={colors.muted}/></Pressable>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scroll,mode==='video'&&videoStyles.scroll]}>
            {mode==='video'?<View style={videoStyles.header}><CharacterAvatar slug={character.together_character_templates.slug} name={name} template={character.together_character_templates} version={character.together_character_versions} size={48}/><View style={videoStyles.headerCopy}><Text accessibilityRole="header" style={videoStyles.title}>Create a moment</Text><Text style={videoStyles.name}>with {name}</Text></View></View>:<><View style={styles.portrait}><CharacterAvatar slug={character.together_character_templates.slug} name={name} template={character.together_character_templates} version={character.together_character_versions} size={80}/></View><Text style={styles.title}>{mediaMomentTitle(mode)}</Text></>}
            {mode==='share'?<ShareMoment photoSharingEntitled={photoSharingEntitled} onShareLibrary={onShareLibrary} onTakePhoto={onTakePhoto} onPhotoSharingUpgrade={onPhotoSharingUpgrade}/>:mode==='photo'?<PhotoComposer name={name} description={description} setDescription={setDescription} onRequest={onPhotoRequest} onSubmit={submitPhoto} spicyUnlocked={spicyUnlocked} onToggleSpicy={()=>{const unavailable=spicyUnavailableCopy(Platform.OS);if(unavailable){Alert.alert(unavailable.title,unavailable.message);return;}setSpicyUnlocked((current)=>!current);}}/>:<>
              {loading?<View style={videoStyles.loading}><ActivityIndicator color={VIDEO_ACCENT}/><Text style={styles.muted}>Checking account availability…</Text></View>:null}
              {!loading&&options&&!options.available&&!options.routes.length?<ErrorCopy text="Direct video is not available for this account yet."/>:null}
              {options?.routes.length?<>
                <VideoLocationPicker options={options.locationOptions} source={locationSource} locationId={locationId} onChange={(source,id)=>{setLocationSource(source);setLocationId(id);}} disabled={submitting}/>
                <Text style={videoStyles.label}>What happens in this moment?</Text>
                <VideoPromptField testID="direct-video-prompt" value={description} onChange={setDescription} disabled={submitting||!route} placeholder={`What should ${name} do in this video?`} suggestions={ideas} onEnhance={async(draft)=>{if(!route)throw new Error('Choose a video model first.');const result=await enhanceVideoPrompt({sourceMode:'generated_first_frame',characterInstanceId:character.id,conversationId,routeId:route.id,settings:{model:route.id,sound,resolution,duration:durationSeconds,expectedCredits:creditCost},aspectRatio,locationSource,...(locationSource==='place'&&locationId?{locationId}:{}),prompt:draft,requestId:createClientRequestId()});return result.prompt;}}/>

                <Text style={videoStyles.label}>Video quality</Text>
                <VideoModelPicker routes={options.routes} selectedRouteId={routeId} duration={durationSeconds} resolution={resolution} sound={standardSound.current} disabled={submitting} onSelect={selectRoute}/>
                {route?<VideoSettingsControls route={route} resolution={resolution} duration={durationSeconds} sound={sound} onResolution={(v)=>{touched.current=true;setResolution(v);}} onDuration={(v)=>{touched.current=true;setDurationSeconds(v);}} onSound={(v)=>{touched.current=true;standardSound.current=v;setSound(v);}} disabled={submitting} frame={aspectRatio} onFrame={setAspectRatio}/>:null}
                {error&&options.available?<ErrorCopy text={error}/>:null}
              </>:null}
              {!options?.available&&error?<View style={styles.retryWrap}><ErrorCopy text={error}/><Pressable accessibilityRole="button" accessibilityLabel="Retry loading direct video options" disabled={loading} onPress={()=>{touched.current=false;loadedVideoOptionsFor.current=null;setOptions(cachedVideoOptions());setRetryKey((value)=>value+1);}} style={styles.retryButton}><Text style={styles.retryText}>Try again</Text></Pressable></View>:null}
            </>}
            {mode!=='video'?<Pressable accessibilityRole="button" onPress={onClose} style={styles.cancel}><Text style={styles.cancelText}>Not now</Text></Pressable>:null}
          </ScrollView>
          {mode==='video'?<View style={videoStyles.footer}><VideoCreateFooter testID="create-direct-video" cost={creditCost} balance={loading?null:options?.creditBalance??null} disabledReason={disabledReason??(!canCreate?'Choose supported video settings.':null)} submitting={submitting} onCreate={()=>void submitVideo()} onBuyCredits={onBuyCredits}/></View>:null}
        </Surface>
      </KeyboardAvoidingView>
    </View>
  </Modal>;
}

function ShareMoment({photoSharingEntitled,onShareLibrary,onTakePhoto,onPhotoSharingUpgrade}:{photoSharingEntitled:boolean;onShareLibrary:()=>void;onTakePhoto?:()=>void;onPhotoSharingUpgrade:()=>void}){
  const choose=photoSharingEntitled?onShareLibrary:onPhotoSharingUpgrade,take=photoSharingEntitled?onTakePhoto:onPhotoSharingUpgrade;
  return <View style={styles.shareSection}>
    <View style={styles.shareActions}><Pressable testID="share-photo-library" accessibilityRole="button" accessibilityLabel="Upload a photo from your library" onPress={choose} style={styles.sharePrimary}><ImagePlus size={17} color="#C7A6FF"/><Text style={styles.primaryText}>Upload photo</Text></Pressable>{take?<Pressable testID="share-photo-camera" accessibilityRole="button" accessibilityLabel="Take a photo" onPress={take} style={styles.shareSecondary}><Camera size={17} color={colors.text}/><Text style={styles.shareSecondaryText}>Take photo</Text></Pressable>:null}</View>
    <Text style={styles.privateCopy}>One photo per message · Private · Originals expire after 30 days</Text>
  </View>;
}
function PhotoComposer({name,description,setDescription,onRequest,onSubmit,spicyUnlocked,onToggleSpicy}:{name:string;description:string;setDescription:(value:string)=>void;onRequest:(request:string,options?:PhotoRequestOptions)=>void;onSubmit:()=>void;spicyUnlocked:boolean;onToggleSpicy:()=>void}){
  const [spiceHovered,setSpiceHovered]=useState(false);
  return <>
  <View style={styles.selfieRow}>
    <Pressable accessibilityLabel={`Ask ${name} for a selfie${spicyUnlocked?' with adult generation unlocked':''}`} onPress={()=>onRequest(selfiePhotoRequest(spicyUnlocked),{messagePresentation:ONE_TAP_SELFIE_MESSAGE_PRESENTATION})} style={[styles.primary,styles.selfieButton]}><Sparkles size={17} color="#C7A6FF"/><Text style={styles.primaryText}>Send me a selfie</Text></Pressable>
    {Platform.OS==='web'?<View style={spiceTooltipStyles.anchor}>
      <Pressable testID="photo-spicy-toggle" accessibilityRole="switch" accessibilityLabel="Unlock adult selfie generation" accessibilityHint="Changes only the one-tap selfie request." accessibilityState={{checked:spicyUnlocked}} onHoverIn={()=>setSpiceHovered(true)} onHoverOut={()=>setSpiceHovered(false)} onPress={onToggleSpicy} style={[styles.spicyToggle,spicyUnlocked&&styles.spicyToggleActive]}><Text style={styles.spicyEmoji}>🌶️</Text></Pressable>
      {Platform.OS==='web'&&spiceHovered?<View pointerEvents="none" style={spiceTooltipStyles.tooltip}><Text style={spiceTooltipStyles.text}>{spicyUnlocked?'Remove spice from their selfie image':'Add spice to their selfie image'}</Text></View>:null}
    </View>:null}
  </View>
  <Text style={styles.label}>CUSTOM PROMPT</Text>
  <View style={styles.descriptionRow}><TextInput accessibilityLabel="Describe the exact photo you want" value={description} onChangeText={setDescription} onSubmitEditing={onSubmit} placeholder="Describe what you want…" placeholderTextColor={colors.dimmed} maxLength={320} returnKeyType="send" style={styles.descriptionInput}/><Pressable accessibilityRole="button" accessibilityLabel={`Ask ${name} for this photo`} accessibilityState={{disabled:!description.trim()}} disabled={!description.trim()} onPress={onSubmit} style={[styles.descriptionSubmit,!description.trim()&&styles.disabled]}><Send size={17} color="#fff"/></Pressable></View>
</>}
const spiceTooltipStyles=StyleSheet.create({
  anchor:{position:'relative',zIndex:2},
  tooltip:{position:'absolute',right:0,bottom:62,minWidth:206,paddingHorizontal:11,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:'rgba(203,168,255,.36)',backgroundColor:'#21172E',shadowColor:'#000',shadowOpacity:.35,shadowRadius:10,shadowOffset:{width:0,height:5}},
  text:{color:colors.text,fontSize:12,fontWeight:'700',textAlign:'center'},
});
function ErrorCopy({text}:{text:string}){return <View style={styles.error}><Text style={styles.danger}>{text}</Text></View>}

const styles=StyleSheet.create({backdrop:{flex:1,alignItems:'center',justifyContent:'center',padding:20},backdropCompact:{justifyContent:'flex-end',paddingHorizontal:0,paddingTop:42},frame:{width:'100%',maxWidth:560,maxHeight:'94%'},frameCompact:{maxWidth:'100%',maxHeight:'100%'},modal:{width:'100%',maxHeight:'100%',borderRadius:radius.xl,borderColor:'rgba(201,168,255,.28)',backgroundColor:'rgba(28,21,39,.88)',shadowColor:'#7A42E8',shadowOpacity:.3,shadowRadius:28,shadowOffset:{width:0,height:14},overflow:'hidden'},modalCompact:{borderBottomLeftRadius:0,borderBottomRightRadius:0},close:{position:'absolute',zIndex:3,right:14,top:14,width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(255,255,255,.06)'},scroll:{alignItems:'center',paddingHorizontal:28,paddingTop:28,paddingBottom:22},portrait:{width:82,height:82,borderRadius:41,alignItems:'center',justifyContent:'center',overflow:'hidden',marginBottom:16,backgroundColor:colors.elevated,borderWidth:1,borderColor:'rgba(255,255,255,.16)'},title:{fontFamily:'Georgia',fontSize:28,color:colors.text,textAlign:'center'},shareSection:{width:'100%',marginTop:18},shareActions:{flexDirection:'row',flexWrap:'wrap',gap:8},sharePrimary:{flex:1,minWidth:140,minHeight:48,borderRadius:radius.md,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,backgroundColor:'rgba(255,255,255,.035)',borderWidth:1,borderColor:'rgba(166,108,255,.72)'},shareSecondary:{flex:1,minWidth:125,minHeight:48,borderRadius:radius.md,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,backgroundColor:'rgba(255,255,255,.065)',borderWidth:1,borderColor:'rgba(255,255,255,.13)'},shareSecondaryText:{color:colors.text,fontSize:13,fontWeight:'900'},privateCopy:{color:colors.dimmed,fontSize:10,lineHeight:15,marginTop:10,textAlign:'center'},copy:{maxWidth:430,color:colors.textSecondary,fontSize:14,lineHeight:21,textAlign:'center',marginTop:9,marginBottom:8},label:{alignSelf:'flex-start',color:colors.dimmed,fontSize:9,fontWeight:'900',letterSpacing:1.2,marginTop:18,marginBottom:8},selfieRow:{width:'100%',flexDirection:'row',alignItems:'center',gap:9,marginTop:18},selfieButton:{flex:1,backgroundColor:'rgba(255,255,255,.035)',borderColor:'rgba(166,108,255,.72)'},spicyToggle:{width:54,height:54,borderRadius:radius.md,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(255,255,255,.055)',borderWidth:1,borderColor:'rgba(203,168,255,.20)'},spicyToggleActive:{backgroundColor:'rgba(216,62,234,.22)',borderColor:'rgba(255,111,151,.72)',shadowColor:'#D83EEA',shadowOpacity:.35,shadowRadius:10},spicyToggleLocked:{opacity:.55},spicyEmoji:{fontSize:22},primary:{width:'100%',minHeight:54,borderRadius:radius.md,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:9,backgroundColor:'#7545F5',borderWidth:1,borderColor:'rgba(255,255,255,.2)'},primaryText:{color:'#fff',fontSize:14,fontWeight:'900'},disabled:{opacity:.42},descriptionRow:{width:'100%',flexDirection:'row',alignItems:'center',gap:8},descriptionInput:{flex:1,minWidth:0,minHeight:46,paddingHorizontal:13,borderRadius:radius.md,color:colors.text,fontSize:13,backgroundColor:'rgba(7,5,12,.52)',borderWidth:1,borderColor:'rgba(203,168,255,.24)'},descriptionSubmit:{width:46,height:46,borderRadius:radius.md,alignItems:'center',justifyContent:'center',backgroundColor:'#7545F5'},loading:{minHeight:100,alignItems:'center',justifyContent:'center',gap:8},muted:{color:colors.muted,fontSize:12},contentHelp:{width:'100%',color:colors.textSecondary,fontSize:11,lineHeight:17,marginBottom:10},sfwNotice:{width:'100%',minHeight:44,paddingHorizontal:13,borderRadius:radius.pill,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,borderWidth:1,borderColor:'rgba(121,230,180,.28)',backgroundColor:'rgba(121,230,180,.08)'},sfwNoticeText:{color:'#A7F2CF',fontSize:12,fontWeight:'900'},referenceCard:{width:'100%',marginTop:10,padding:12,borderRadius:radius.md,flexDirection:'row',alignItems:'center',gap:8,backgroundColor:'rgba(117,69,245,.10)',borderWidth:1,borderColor:'rgba(199,166,255,.20)'},referenceText:{flex:1,color:colors.textSecondary,fontSize:12},routeList:{width:'100%',gap:8},modelGroup:{width:'100%',gap:7},modelGroupTitle:{color:colors.muted,fontSize:9,fontWeight:'900',textTransform:'uppercase',letterSpacing:1.1,marginTop:3},route:{padding:12,borderRadius:radius.md,borderWidth:1,borderColor:'rgba(203,168,255,.16)',backgroundColor:'rgba(255,255,255,.04)'},routeSelected:{borderColor:'rgba(216,62,234,.65)',backgroundColor:'rgba(96,29,108,.22)'},routeTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},routeBadges:{flexDirection:'row',alignItems:'center',gap:7},modelCost:{minHeight:28,paddingHorizontal:8,borderRadius:radius.pill,flexDirection:'row',alignItems:'center',gap:5,backgroundColor:'rgba(216,62,234,.15)',borderWidth:1,borderColor:'rgba(216,62,234,.34)'},modelCostValue:{color:colors.text,fontSize:12,fontWeight:'900'},modelCostSummary:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap',marginTop:7},modelCostLabel:{color:colors.rose,fontSize:8,fontWeight:'900',letterSpacing:.8},modelCostSettings:{color:colors.muted,fontSize:10,fontWeight:'700'},badgeList:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:6},routeBadge:{color:'#FFBBD2',fontSize:9,fontWeight:'900',textTransform:'uppercase'},routeName:{color:colors.text,fontWeight:'900',flex:1},routeCopy:{color:colors.muted,fontSize:11,lineHeight:16,marginTop:4},endpoint:{color:colors.dimmed,fontSize:9,marginTop:3,fontFamily:Platform.OS==='web'?'monospace':undefined},videoInput:{width:'100%',minHeight:94,maxHeight:150,padding:13,borderRadius:radius.md,color:colors.text,fontSize:14,textAlignVertical:'top',backgroundColor:'rgba(7,5,12,.52)',borderWidth:1,borderColor:'rgba(203,168,255,.24)'},promptCount:{width:'100%',color:colors.dimmed,fontSize:10,lineHeight:15,marginTop:6},durationHint:{width:'100%',color:colors.muted,fontSize:10,lineHeight:15,marginTop:-3,marginBottom:8},suggestions:{width:'100%',flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:8},suggestion:{paddingHorizontal:10,paddingVertical:7,borderRadius:radius.pill,borderWidth:1,borderColor:'rgba(203,168,255,.16)',backgroundColor:'rgba(255,255,255,.035)'},suggestionText:{color:colors.textSecondary,fontSize:10,fontWeight:'700'},locationChoices:{width:'100%',gap:8},locationChoice:{width:'100%',minHeight:54,paddingHorizontal:12,paddingVertical:8,borderRadius:radius.md,flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:'rgba(203,168,255,.18)',backgroundColor:'rgba(255,255,255,.04)'},locationChoiceSelected:{borderColor:'#A66CFF',backgroundColor:'rgba(117,69,245,.25)'},locationLabel:{color:colors.text,fontSize:12,fontWeight:'900'},locationDetail:{color:colors.muted,fontSize:10,marginTop:2},placeList:{width:'100%',marginTop:8,gap:6},placeOption:{width:'100%',minHeight:48,paddingHorizontal:11,paddingVertical:7,borderRadius:radius.md,flexDirection:'row',alignItems:'center',gap:9,borderWidth:1,borderColor:'rgba(203,168,255,.14)',backgroundColor:'rgba(7,5,12,.35)'},placeOptionSelected:{borderColor:'#A66CFF',backgroundColor:'rgba(117,69,245,.18)'},placeCopy:{flex:1,minWidth:0},placeName:{color:colors.textSecondary,fontSize:12,fontWeight:'800'},placeDetail:{color:colors.dimmed,fontSize:9,marginTop:2},choiceRow:{width:'100%',flexDirection:'row',flexWrap:'wrap',gap:8},choice:{minHeight:44,paddingHorizontal:14,borderRadius:radius.pill,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'rgba(203,168,255,.18)',backgroundColor:'rgba(255,255,255,.04)'},choiceSelected:{borderColor:'#A66CFF',backgroundColor:'rgba(117,69,245,.25)'},choiceText:{color:colors.textSecondary,fontSize:12,fontWeight:'800'},choiceTextSelected:{color:'#fff'},audioCard:{width:'100%',marginTop:16,padding:12,borderRadius:radius.md,flexDirection:'row',alignItems:'flex-start',gap:9,borderWidth:1,borderColor:'rgba(203,168,255,.18)',backgroundColor:'rgba(117,69,245,.08)'},audioTitle:{color:colors.text,fontSize:12,fontWeight:'900'},audioCopy:{color:colors.muted,fontSize:10,lineHeight:15,marginTop:2},priceRow:{width:'100%',marginTop:18,padding:12,borderRadius:radius.md,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderWidth:1,borderColor:'rgba(203,168,255,.18)'},price:{flexDirection:'row',alignItems:'center',gap:7},priceText:{color:colors.text,fontWeight:'900'},balance:{color:colors.textSecondary,fontSize:12,fontWeight:'800'},danger:{color:colors.danger,fontSize:12,fontWeight:'700'},creditWarning:{width:'100%',marginTop:9,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},buy:{color:colors.rose,fontWeight:'900',fontSize:12},error:{width:'100%',marginTop:10,padding:10,borderRadius:radius.md,backgroundColor:'rgba(255,113,129,.10)',borderWidth:1,borderColor:'rgba(255,113,129,.22)'},retryWrap:{width:'100%'},retryButton:{alignSelf:'flex-start',minHeight:44,justifyContent:'center',paddingHorizontal:16,marginTop:8,borderRadius:radius.pill,borderWidth:1,borderColor:'rgba(203,168,255,.24)',backgroundColor:'rgba(255,255,255,.055)'},retryText:{color:colors.text,fontWeight:'900',fontSize:12},cancel:{minHeight:44,justifyContent:'center',paddingHorizontal:18,paddingTop:8,paddingBottom:2},cancelText:{color:colors.muted,fontSize:12,fontWeight:'700'}});

const videoStyles=StyleSheet.create({frame:{maxWidth:680},modal:{borderWidth:1,borderRadius:20,backgroundColor:'#19151F',shadowOpacity:0,shadowRadius:0,borderColor:colors.border},scroll:{paddingHorizontal:22,paddingTop:22,paddingBottom:12},header:{width:'100%',flexDirection:'row',alignItems:'center',gap:12,paddingRight:36,marginBottom:10},headerCopy:{flex:1},title:{fontFamily:'Georgia',fontSize:24,color:colors.text},name:{color:colors.textSecondary,fontSize:12,lineHeight:18,marginTop:3},label:{width:'100%',color:colors.text,fontSize:13,fontWeight:'600',marginTop:14,marginBottom:9},loading:{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:10},footer:{paddingHorizontal:22,paddingBottom:18}});
