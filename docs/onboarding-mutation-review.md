# Onboarding and profile mutation review

Current invariants for profile setup, legal acceptance, profile writes, photos, crop and activation. Identity belongs to `SessionController`; domain work uses its bearer client and combined abort signal. There are no automatic domain mutation effects. Post-creation setup order, activation placement (W7-R) and Android parity status are in the [parity matrix](android-parity-matrix.md); management entry is in [Home management](home-management.md); silent resume rules are in the [resume review](resume-glitch.md).

## Mutation and response paths

| Path | Invariant / installation | Failure / concurrency |
| --- | --- | --- |
| Initial load, resume, retry | Legal status/catalog joined by type/version/action; profile and photos installed together; an unsatisfied legal status with no documents is inconsistent, never satisfied | Single owner, abort on cleanup; invalid legal/profile/photo payload blocks mutations; explicit refresh recovers. Resume refreshes only when no operation owns the lock |
| Session-to-onboarding presentation | Shared Reals branding/loading while the session is checking/loading or onboarding has no model and is busy; ready screens appear only after model installation | Derived from existing phase/model/busy state; no extra readiness callback, timer or installation path |
| Auxiliary DRAFT Home read / retry | Interaction state is true, false or unknown; a failed read cannot assert absence or presence | Transient/malformed failures allow completion with an unknown-state notice; abort, authorization and terminal/account errors propagate |
| Legal action | Exact current required action/version; refresh status/catalog | Reload even on stale-version conflict; never infer acceptance |
| Profile form / country catalog | A new profile's country is automatic only until an explicit choice: AR only from a catalog containing AR; existing values and explicit choices (including empty) win. Sensitive choices (gender, interested genders, intention) start empty for a new profile; intention and interested genders validate independently | No default-setting effect or extra requests; catalog refresh cannot overwrite choices; the effective country is validated against the current catalog on submit; one validator handles native-required and custom errors and focuses the first invalid control; new birth date stays empty |
| Create | One explicit submit; validate the DRAFT response | Shared synchronous lock; reconcile an uncertain result before another submit |
| Details / filters | Separate contract bodies; backend status authoritative | No optimistic lifecycle update; refresh after write |
| Dual-thumb ages / numeric drafts | Controlled integer interval 18–99; slider and numeric changes install both fields atomically; incomplete/out-of-range numeric drafts stay local until blur/Enter clamps or restores them | Mirrored brackets have separate 44px hit areas even at equal values; explicit thumb wins, nearest thumb wins with ties to minimum; one captured primary pointer per gesture; cleanup releases only owned resources |
| Photo add / replace / delete / reorder | ID targets; full placement list; profile/photos atomic refresh | All writes serialized; no mutation retry; failed refresh blocks further writes; no optimistic order |
| Picker / external file drop | Ready current session, verified email, reconciled state, no mutation or crop owner; exactly one JPEG/PNG passes the shared 15 MB/nonempty check before the crop pipeline | Synchronous crop ownership rejects a second selection; abort/phase/identity guards reject stale callbacks; file drags never reorder photos |
| Authenticity presentation | Translate every supported backend status; photo validation is distinct from profile authenticity | No inferred activation eligibility, verification mutation or fabricated trust state |
| Email send / reload | Firebase owns verification; refresh token; the section exists only while unverified; install the guarded result immediately | 60 s send / 10 s check cooldown; identity guard; reconciliation still required before photo/activation actions unlock |
| Activation | Only on the main DRAFT setup surface; uses the persisted profile (unsaved editor input neither blocks nor is submitted); disabled while Firebase email is unverified | Success only after confirmed activation (a confirmed ACTIVE profile exits setup even if the response was lost); uncertain writes keep the lane blocked until «Consultar estado» reads; resend alone cannot enable activation |
| Sign-out / identity change | Session generation rejects old results | Abort all component work on cleanup; no business transitions in cleanup |

StrictMode may repeat reads, never writes. Transient errors retain the authenticated identity; terminal/account errors return to session reconciliation. No credentials or private URLs are logged.

## Photo grid and reordering

Android references: [ProfilePhotosSection.kt](../../reals-app/app/src/main/java/com/reals/app/ui/profile/ProfilePhotosSection.kt) (PhotoGrid, FilledPhotoSlot, EmptyPhotoSlot, DraggedPhotoGhost) and [ProfilePhotoReorder.kt](../../reals-app/app/src/main/java/com/reals/app/ui/profile/ProfilePhotoReorder.kt).

- Nine square frames in three columns at every width. Occupied slots have a 24px X inside a 44px delete target and a compact Cambiar action; empty slots show + / Agregar. Positions are in accessible names. Only `NEEDS_REVIEW` and `REJECTED` produce En revisión / Rechazada badges; raw validation/moderation flags are never rendered.
- Mouse/pen drag starts after 4px. Touch must stay within an 8px slop for 500ms; before activation native scrolling continues, after activation a non-passive listener on the grid prevents scrolling. Keyboard: Space/Enter picks up, arrows/Home/End choose among nine positions, Enter/Space moves, Escape/Tab cancels.
- `photoReorder.ts` implements Android swap semantics: an occupied destination swaps, an empty destination moves only the selected ID, holes stay. The complete placement list goes to PUT `/api/me/profile/photos/reorder`; no-op, invalid and missing-ID operations send nothing.
- Each gesture owns its pointer/touch identifier and hold timer; cancel, lost capture, blur, background, disable, photo refresh and unmount discard ownership. A repeated end event cannot commit twice. External `Files` drops go through the guarded file selection path; internal gestures never construct files.

## Crop preparation and preview

- `cropImage.ts` inspects JPEG/PNG dimensions and orientation before decoding. Source limits: 15 MB, 32 MP, 16000px per side. The processed bitmap fits 2400px per axis and 4 MP, preserving aspect ratio. EXIF rotation/mirroring is delegated to `createImageBitmap` with `imageOrientation: 'from-image'`.
- The preview draws that processed bitmap on a fixed 560×700 canvas; no original-file `<img>` or object URL. Preview and export share the same source rectangle (`drawCrop`). Export: JPEG 1080×1350, quality 0.9. Zoom (1.00–4.00) changes only source coordinates; it never resizes canvases or decodes again.
- Pointer deltas are captured as numbers before queued state updates. Root cause of the confirmed blank-dialog crash: functional updaters dereferenced a drag ref that pointer-up had already cleared. Keep deltas snapshotted.
- File generations reject obsolete decode/export completions, close late or owned bitmaps, cancel animation frames and clear canvas storage. StrictMode's first scheduled decode is cancelled before allocation. Decode, context-loss and export failures show visible errors; Retry/Cancel stay available and a failed preview cannot be confirmed.

## Open manual checks

- Crop: interactive Chrome on Windows with a real large photo and hardware acceleration, DevTools native/GPU memory profiling over repeated open/zoom/cancel, and physical Chrome Android touch/background/resume. Extreme aspect ratios may look upscaled after bounded downsampling. No HEIC or Safari claim.
- Photo grid: real OS file dragging (the harness used DataTransfer), authenticated reorder/delete/upload, physical Chrome Android long-press/context menu and page scroll, TalkBack, and light/dark on physical devices.
- Age slider: full create/filter screens in interactive Windows Chrome and physical Chrome Android.

History: pre-cleanup [Stage C mutation review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/onboarding-mutation-review.md), [crop investigation](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/crop-preview-review.md), [photo grid review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/photo-grid-reorder-review.md) and [UX/runtime audit (sensitive defaults, validation)](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/ux-runtime-audit.md).
