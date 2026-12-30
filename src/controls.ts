import * as mdi from "@mdi/js";

type V = Record<string, any>;
/** Tell-tale colours follow the ones used on real dashboards. */
export const TONES = { green: "#3ddc6e", blue: "#3f9bff", amber: "#ffb020", red: "#ff4238", white: "#f2f5f8" };

export type Control = {
	label: string;
	group: string;
	icon: string;
	tone?: keyof typeof TONES;
	/** Real state read back from the truck. Undefined when the game does not report it. */
	on?: (v: V) => boolean;
	/** Lamp currently lit; defaults to `on`. Blinkers flash with the real ones. */
	lit?: (v: V) => boolean;
	iconWhen?: (v: V) => string | undefined;
	/** Small sign in the corner: up, down, plus, minus... */
	badge?: "up" | "down" | "plus" | "minus" | "next" | "previous";
	value?: (v: V) => string | undefined;
};

const D = "Conduite", L = "Feux et visibilité", T = "Camion et remorque", C = "Cabine et caméras", R = "Radio", G = "Jeu";

/** Keys are the game's own input ("mix") names. */
export const CONTROLS: Record<string, Control> = {
	engine: { label: "Moteur", group: D, icon: mdi.mdiEngine, tone: "green", on: (v) => v["truck.engine.enabled"] },
	engineelect: { label: "Contact", group: D, icon: mdi.mdiCarKey, tone: "amber", on: (v) => v["truck.electric.enabled"] },
	parkingbrake: { label: "Frein parking", group: D, icon: mdi.mdiCarBrakeParking, tone: "red", on: (v) => v["truck.brake.parking"] },
	cruiectrl: { label: "Régulateur", group: D, icon: mdi.mdiCarCruiseControl, tone: "green", on: (v) => v["truck.cruise_control"] > 0 },
	cruiectrlinc: { label: "Régul. +", group: D, icon: mdi.mdiCarCruiseControl, badge: "plus" },
	cruiectrldec: { label: "Régul. −", group: D, icon: mdi.mdiCarCruiseControl, badge: "minus" },
	cruiectrlres: { label: "Reprise régul.", group: D, icon: mdi.mdiCarCruiseControl, badge: "next" },
	accmode: { label: "Régul. adaptatif", group: D, icon: mdi.mdiCarCruiseControl },
	gearup: { label: "Rapport +", group: D, icon: mdi.mdiCarShiftPattern, badge: "up" },
	geardown: { label: "Rapport −", group: D, icon: mdi.mdiCarShiftPattern, badge: "down" },
	geardrive: { label: "Marche avant", group: D, icon: mdi.mdiAlphaDCircleOutline, tone: "green", on: (v) => v["truck.displayed.gear"] > 0 },
	gear0: { label: "Point mort", group: D, icon: mdi.mdiAlphaNCircleOutline, tone: "white", on: (v) => v["truck.displayed.gear"] === 0 },
	gearreverse: { label: "Marche arrière", group: D, icon: mdi.mdiAlphaRCircleOutline, tone: "white", on: (v) => v["truck.displayed.gear"] < 0 },
	gearsel1tgl: { label: "Gamme", group: D, icon: mdi.mdiCarShiftPattern, badge: "next" },
	gearsel2tgl: { label: "Splitter", group: D, icon: mdi.mdiCarShiftPattern, badge: "plus" },
	transemi: { label: "Boîte auto/manu", group: D, icon: mdi.mdiCarShiftPattern },
	retarderup: { label: "Ralentisseur +", group: D, icon: mdi.mdiCarBrakeRetarder, tone: "green", badge: "plus", on: (v) => v["truck.brake.retarder"] > 0, value: (v) => v["truck.brake.retarder"] ? String(v["truck.brake.retarder"]) : undefined },
	retarderdown: { label: "Ralentisseur −", group: D, icon: mdi.mdiCarBrakeRetarder, tone: "green", badge: "minus", on: (v) => v["truck.brake.retarder"] > 0, value: (v) => v["truck.brake.retarder"] ? String(v["truck.brake.retarder"]) : undefined },
	retarder0: { label: "Ralentisseur off", group: D, icon: mdi.mdiCarBrakeRetarder },
	engbraketog: { label: "Frein moteur", group: D, icon: mdi.mdiCarBrakeHold, tone: "amber", on: (v) => v["truck.brake.motor"] },
	motorbrake: { label: "Frein moteur (maintien)", group: D, icon: mdi.mdiCarBrakeHold, tone: "amber", on: (v) => v["truck.brake.motor"] },
	laneassist: { label: "Aide au maintien", group: D, icon: mdi.mdiRoadVariant },
	laneassmode: { label: "Mode maintien", group: D, icon: mdi.mdiRoadVariant, badge: "next" },
	embrake: { label: "Freinage d'urgence", group: D, icon: mdi.mdiCarBrakeAlert },
	tranpwrmode: { label: "Mode de boîte", group: D, icon: mdi.mdiLeaf },

	light: {
		label: "Feux", group: L, icon: mdi.mdiCarLightDimmed, tone: "green", on: (v) => v["truck.light.parking"] || v["truck.light.beam.low"],
		iconWhen: (v) => (v["truck.light.parking"] && !v["truck.light.beam.low"] ? mdi.mdiCarParkingLights : undefined),
	},
	lightoff: { label: "Feux éteints", group: L, icon: mdi.mdiLightbulbOff },
	lightpark: { label: "Feux position", group: L, icon: mdi.mdiCarParkingLights, tone: "green", on: (v) => v["truck.light.parking"] },
	lighton: { label: "Croisement", group: L, icon: mdi.mdiCarLightDimmed, tone: "green", on: (v) => v["truck.light.beam.low"] },
	hblight: { label: "Pleins phares", group: L, icon: mdi.mdiCarLightHigh, tone: "blue", on: (v) => v["truck.light.beam.high"] },
	lighthorn: { label: "Appel de phares", group: L, icon: mdi.mdiSpotlightBeam },
	beacon: { label: "Gyrophare", group: L, icon: mdi.mdiAlarmLight, tone: "amber", on: (v) => v["truck.light.beacon"] },
	lblinker: { label: "Clignotant G", group: L, icon: mdi.mdiArrowLeftBold, tone: "green", on: (v) => v["truck.lblinker"], lit: (v) => v["truck.light.lblinker"] },
	rblinker: { label: "Clignotant D", group: L, icon: mdi.mdiArrowRightBold, tone: "green", on: (v) => v["truck.rblinker"], lit: (v) => v["truck.light.rblinker"] },
	flasher4way: { label: "Warnings", group: L, icon: mdi.mdiHazardLights, tone: "red", on: (v) => v["truck.hazard.warning"], lit: (v) => v["truck.light.lblinker"] || v["truck.light.rblinker"] },
	wipers: { label: "Essuie-glaces +", group: L, icon: mdi.mdiWiper, tone: "green", badge: "plus", on: (v) => v["truck.wipers"] },
	wipersback: { label: "Essuie-glaces −", group: L, icon: mdi.mdiWiper, tone: "green", badge: "minus", on: (v) => v["truck.wipers"] },
	wipers0: { label: "Essuie-glaces off", group: L, icon: mdi.mdiWiper },
	cabinlight: { label: "Plafonnier", group: L, icon: mdi.mdiDomeLight },

	attach: { label: "Atteler", group: T, icon: mdi.mdiTruckTrailer, tone: "green", on: (v) => v["trailer.connected"] },
	diflock: { label: "Blocage diff.", group: T, icon: mdi.mdiCarTractionControl, tone: "amber", on: (v) => v["truck.differential_lock"] },
	liftaxle: { label: "Essieu camion", group: T, icon: mdi.mdiTire, tone: "amber", badge: "up", on: (v) => v["truck.lift_axle"] },
	liftaxlet: { label: "Essieu remorque", group: T, icon: mdi.mdiTire, tone: "amber", badge: "up", on: (v) => v["truck.trailer.lift_axle"] },
	trailerbrake: { label: "Frein remorque", group: T, icon: mdi.mdiCarBrakeAlert, tone: "red" },
	frontsuspup: { label: "Susp. avant", group: T, icon: mdi.mdiCarLiftedPickup, badge: "up" },
	frontsuspdwn: { label: "Susp. avant", group: T, icon: mdi.mdiCarLiftedPickup, badge: "down" },
	rearsuspup: { label: "Susp. arrière", group: T, icon: mdi.mdiTruckFlatbed, badge: "up" },
	rearsuspdwn: { label: "Susp. arrière", group: T, icon: mdi.mdiTruckFlatbed, badge: "down" },
	trlrsuspup: { label: "Susp. remorque", group: T, icon: mdi.mdiTruckTrailer, badge: "up" },
	trlrsuspdwn: { label: "Susp. remorque", group: T, icon: mdi.mdiTruckTrailer, badge: "down" },
	suspreset: { label: "Susp. route", group: T, icon: mdi.mdiRestore },
	slideaxlefwd: { label: "Essieu avant", group: T, icon: mdi.mdiArrowExpandHorizontal, badge: "next" },
	slideaxlebwd: { label: "Essieu arrière", group: T, icon: mdi.mdiArrowExpandHorizontal, badge: "previous" },
	slideaxleman: { label: "Essieu coulissant", group: T, icon: mdi.mdiArrowExpandHorizontal },
	parking_cams: { label: "Caméras parking", group: T, icon: mdi.mdiCameraRear },

	horn: { label: "Klaxon", group: C, icon: mdi.mdiBugle },
	airhorn: { label: "Trompe", group: C, icon: mdi.mdiAirHorn },
	lwinopen: { label: "Vitre gauche", group: C, icon: mdi.mdiCarDoor, badge: "down" },
	lwinclose: { label: "Vitre gauche", group: C, icon: mdi.mdiCarDoor, badge: "up" },
	rwinopen: { label: "Vitre droite", group: C, icon: mdi.mdiCarDoor, badge: "down" },
	rwinclose: { label: "Vitre droite", group: C, icon: mdi.mdiCarDoor, badge: "up" },
	winlshadeup: { label: "Store gauche", group: C, icon: mdi.mdiBlindsHorizontal, badge: "up" },
	winlshadedwn: { label: "Store gauche", group: C, icon: mdi.mdiBlindsHorizontal, badge: "down" },
	winrshadeup: { label: "Store droit", group: C, icon: mdi.mdiBlindsHorizontal, badge: "up" },
	winrshadedwn: { label: "Store droit", group: C, icon: mdi.mdiBlindsHorizontal, badge: "down" },
	showmirrors: { label: "Rétroviseurs", group: C, icon: mdi.mdiMirrorRectangle },
	cam1: { label: "Intérieur", group: C, icon: mdi.mdiSteering },
	cam2: { label: "Extérieur", group: C, icon: mdi.mdiTruck },
	cam3: { label: "Vue dessus", group: C, icon: mdi.mdiArrowCollapseDown },
	cam4: { label: "Vue toit", group: C, icon: mdi.mdiCameraControl },
	cam5: { label: "Vue latérale", group: C, icon: mdi.mdiCarDoor },
	cam6: { label: "Pare-chocs", group: C, icon: mdi.mdiCameraFront },
	cam7: { label: "Vue roue", group: C, icon: mdi.mdiTire },
	cam8: { label: "Bord de route", group: C, icon: mdi.mdiCctv },
	camcycle: { label: "Caméra suiv.", group: C, icon: mdi.mdiCameraSwitch },
	camreset: { label: "Recentrer vue", group: C, icon: mdi.mdiCameraMeteringCenter },
	lookleft: { label: "Regard gauche", group: C, icon: mdi.mdiEye, badge: "previous" },
	lookright: { label: "Regard droit", group: C, icon: mdi.mdiEye, badge: "next" },
	display: { label: "Ordi de bord", group: C, icon: mdi.mdiMonitorDashboard },
	infotainment: { label: "Écran central", group: C, icon: mdi.mdiTabletDashboard },
	dashmapzoom: { label: "Zoom GPS bord", group: C, icon: mdi.mdiMagnify },
	tripreset: { label: "RAZ trajet", group: C, icon: mdi.mdiRestore },
	adj_seats: { label: "Réglage siège", group: C, icon: mdi.mdiCarSeat },
	adj_mirrors: { label: "Réglage rétros", group: C, icon: mdi.mdiMirrorRectangle },
	adj_lights: { label: "Hauteur feux", group: C, icon: mdi.mdiCarLightDimmed },
	headreset: { label: "Recentrer tête", group: C, icon: mdi.mdiHeadSync },

	radio: { label: "Lecteur radio", group: R, icon: mdi.mdiRadio },
	radiotoggle: { label: "Radio on/off", group: R, icon: mdi.mdiPlayPause },
	radionext: { label: "Station", group: R, icon: mdi.mdiRadioTower, badge: "next" },
	radioprev: { label: "Station", group: R, icon: mdi.mdiRadioTower, badge: "previous" },
	radioup: { label: "Volume", group: R, icon: mdi.mdiVolumeHigh, badge: "plus" },
	radiodown: { label: "Volume", group: R, icon: mdi.mdiVolumeMedium, badge: "minus" },
	radiofav: { label: "Favori", group: R, icon: mdi.mdiStar },

	activate: { label: "Activer", group: G, icon: mdi.mdiGestureTapButton },
	navmap: { label: "Carte du monde", group: G, icon: mdi.mdiMap },
	advmouse: { label: "Conseiller", group: G, icon: mdi.mdiCompass },
	advzoomout: { label: "Zoom conseiller", group: G, icon: mdi.mdiMagnify },
	gar_man: { label: "Garages", group: G, icon: mdi.mdiGarage },
	services: { label: "Services", group: G, icon: mdi.mdiCarWrench },
	quickpark: { label: "Parking rapide", group: G, icon: mdi.mdiParking },
	quicksave: { label: "Sauvegarde", group: G, icon: mdi.mdiContentSave },
	screenshot: { label: "Capture", group: G, icon: mdi.mdiCamera },
	photo_mode: { label: "Mode photo", group: G, icon: mdi.mdiCameraIris },
	showhud: { label: "Interface", group: G, icon: mdi.mdiEye },
	pause: { label: "Pause", group: G, icon: mdi.mdiPause },
	menu: { label: "Menu", group: G, icon: mdi.mdiMenu },
	mpptt: { label: "Parler (CB)", group: G, icon: mdi.mdiRadioHandheld },
	quick_chat: { label: "Chat rapide", group: G, icon: mdi.mdiChat },
	name_tags: { label: "Pseudos", group: G, icon: mdi.mdiTagText },
	assistact1: { label: "Assistant 1", group: G, icon: mdi.mdiNumeric1BoxOutline },
	assistact2: { label: "Assistant 2", group: G, icon: mdi.mdiNumeric2BoxOutline },
	assistact3: { label: "Assistant 3", group: G, icon: mdi.mdiNumeric3BoxOutline },
};
