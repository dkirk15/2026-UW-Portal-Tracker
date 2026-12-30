import { writeFile } from "node:fs/promises";
import { parseTargetSheetTab } from "../src/lib/targetsParser";
import { enrichTargetsWithPff } from "../src/lib/pffEnricher";

const RB_ROWS = [
  ["P4 STARTERS", "TEAM", "", "", "CARRIES", "YARDS", "TOUCHDOWNS", "CATCHES", "YARDS", "TOUCHDOWNS"],
  ["Antwan Raymond", "Rutgers", "offered by Scottie", "", "162", "810", "6", "15", "181", "1"],
  ["Nate Frazier", "Georgia", "likely draft", "", "76", "471", "9", "6", "46", ""],
  ["Jordon Davison", "Oregon", "offered by Scottie", "", "93", "440", "7", "6", "11", ""],
  ["DeJuan Williams", "Maryland", "offered by Scottie", "", "133", "708", "7", "10", "88", "1"],
  ["Fame Ijeboi", "Purdue", "", "Entering", "204", "831", "11", "24", "179", "1"],
  ["Adam Mohammed", "Cal", "unlikely", "", "125", "541", "6", "24", "229", "1"],
  ["Reuben Owens", "Texas A&M", "", "Entering", "118", "517", "1", "9", "61", ""],
  ["Kendrick Raphael", "SMU", "followed by Scottie", "Entering", "197", "954", "10", "19", "166", "1"],
  ["Tory Blaylock", "Oklahoma", "followed by Scottie", "Entering", "61", "253", "", "6", "31", "1"],
  ["Joe Jackson", "Kansas State", "followed by Walters", "Entering", "115", "473", "2", "15", "136", "2"],
  ["Braylen Russell", "Arkansas", "offered by Scottie", "Entering", "80", "252", "3", "7", "53", ""],
  ["Sedrick Alexander", "Vanderbilt", "", "Entering", "113", "535", "6", "23", "185", "2"],
  [],
  ["G5/FCS"],
  ["Sire Gaines", "Boise State", "offered by UW & Scottie", "", "145", "727", "9", "14", "106", "1"],
  ["Kam Davis", "Liberty", "", "", "158", "1,011", "14", "3", "9", "1"],
  ["James Jones", "NMSU", "", "", "206", "1,242", "6", "13", "69", "1"],
  ["Jai'Den Thomas", "UNLV", "", "Entering", "190", "873", "8", "27", "214", "3"],
  ["Rod Robinson II", "UAB", "offered by Scottie", "Entering", "172", "893", "6", "15", "129", "2"],
  ["Dominic Kelley", "Nevada", "", "", "150", "706", "5", "18", "146", "1"],
  ["Antonio Martin", "MTSU", "", "", "171", "861", "7", "", "", ""],
  ["Scottre Humphrey", "New Mexico", "", "", "151", "754", "14", "2", "19", ""],
  ["Herschel Turner", "Nevada", "", "", "124", "784", "6", "19", "218", "2"],
  ["Samuel Harris", "Wyoming", "offered by Scottie", "Entering", "109", "605", "5", "24", "204", "2"],
  ["AJ Newberry", "Oregon State", "", "Entering", "91", "551", "4", "28", "324", "1"],
  ["Durell Robinson", "Colorado State", "followed by Wadood", "Entering", "139", "584", "10", "10", "106", "1"],
  ["Josiah Johnson", "South Dakota State", "", "", "205", "1,332", "17", "1", "27", ""],
  ["PJ Martin", "South Alabama", "", "Entering", "173", "812", "9", "13", "81", ""],
  ["Jordan Fisher", "UC Davis", "", "Entering", "218", "1,300", "12", "38", "284", "1"],
  [],
  ["P4 BACKUPS"],
  ["Kyson Brown", "ASU", "", "Entering", "76", "389", "1", "21", "114", ""],
  ["Quintrevion Wisner", "FSU", "offered by UW", "Entering", "63", "305", "", "17", "201", "1"],
  ["Christian Clark", "South Carolina", "offered by Scottie", "", "30", "101", "1", "5", "17", ""],
  ["Jason Brown Jr.", "ASU", "offered by Scottie", "Entering", "9", "64", "1", "1", "6", ""],
  ["Anthony League", "Cal", "offered by Scottie", "", "18", "67", "", "23", "146", ""],
  ["James Peoples", "Penn State", "", "", "63", "282", "2", "4", "46", "1"],
  ["Richard Young", "Colorado", "", "Entering", "105", "472", "7", "1", "1", ""],
  ["Damian Henderson", "Colorado", "offered by Scottie", "", "51", "272", "2", "1", "20", ""],
  ["Brandon Tullis", "MSU", "", "", "65", "246", "", "7", "32", ""],
  ["Girard Pringle", "Miami", "offered by Scottie", "Entering", "36", "122", "1", "7", "75", ""],
  ["Jerrick Gibson", "Purdue", "offered by Scottie", "", "20", "63", "", "2", "14", ""],
];

const EDGE_ROWS = [
  ["", "TEAM", "", "", "HEIGHT", "WEIGHT", "SNAPS", "TACKLES", "PRESSURES", "SACKS"],
  ["P4 STARTERS"],
  ["Wendell Gregory", "Kansas State", "", "Entering", "6'3\"", "265", "535", "33", "28", "3"],
  ["Rylan Kennedy", "FSU", "", "Entering", "6'3\"", "251", "438", "28", "28", "7"],
  ["Jaeden Moore", "Pitt", "", "Entering", "6'4\"", "250", "363", "23", "29", "4"],
  ["Sidney Stewart", "Maryland", "", "", "6'2\"", "247", "697", "51", "39", "4"],
  ["Zahir Mathis", "Maryland", "Injury", "", "6'6\"", "240", "", "", "", ""],
  ["Solomon Williams", "Cal", "", "", "6'2\"", "245", "591", "24", "32", "3"],
  ["Zina Umeozulu", "Texas", "Next guy up", "", "6'5\"", "272", "506", "35", "30", "3"],
  ["Paul Oyewale", "TCU", "", "Entering", "6'4\"", "265", "531", "", "31", "3"],
  ["Bryce Davis", "Duke", "", "", "6'3\"", "265", "449", "", "30", "5"],
  [],
  ["G5/FCS STARTERS"],
  ["Matthew Stenbroten", "NDSU", "", "Entering", "6'4\"", "250", "609", "41", "49", "4"],
  ["Dylan Labarbera", "Nevada", "", "Entering", "6'1\"", "248", "659", "82", "58", "6"],
  ["Scoop Gardner Jr.", "W. Michigan", "", "Entering", "6'1\"", "255", "597", "40", "54", "6"],
  ["Tymere Jackson", "Texas State", "", "", "6'5\"", "245", "619", "44", "55", "6"],
  ["Andrew Zock", "Toledo", "", "", "6'2\"", "250", "813", "69", "82", "18"],
  ["Matyus McLain", "WSU", "", "", "6'4\"", "263", "498", "39", "29", "1"],
  ["Takari Hickle", "Oregon State", "", "", "6'3\"", "270", "662", "62", "56", "9"],
  ["Grant Lyons", "Miami-OH", "", "", "6'3\"", "242", "551", "36", "40", "7"],
  ["Anthony Bynum", "GA Southern", "", "Entering", "6'3\"", "255", "594", "59", "50", "8"],
  ["Tae Floyd", "Jax State", "", "Entering", "6'3\"", "250", "460", "42", "28", "6"],
  ["Devin Murphy", "NAU", "", "Entering", "6'2\"", "230", "471", "34", "28", "9"],
  [],
  ["BACKUPS"],
  ["Chiddi Obiazor", "Indiana", "", "", "6'5\"", "280", "149", "3", "10", "0"],
  ["Braylan Shelby", "USC", "", "Entering", "6'5\"", "260", "196", "17", "10", "2"],
  ["Noah Carter", "GA Tech", "", "Entering", "6'5\"", "250", "121", "12", "9", "2"],
  ["JD McKinley", "Cal", "", "", "6'2\"", "250", "342", "22", "17", "2"],
  ["Cam Brandt", "Michigan", "", "Entering", "6'3\"", "270", "64", "2", "2", "0"],
  ["Smith Orogbo", "Texas", "offered by UW", "Entering", "6'4\"", "238", "12", "2", "2", "0"],
  ["Samu Moala", "Texas A&M", "offered by UW", "", "6'4\"", "255", "20", "3", "1", "0"],
  ["Tristian Givens", "Texas A&M", "offered by UW", "", "6'3\"", "232", "65", "7", "6", "0"],
  ["Elijah Rushing", "Oregon", "offered by UW", "", "6'6\"", "290", "184", "9", "5", "1"],
];

const memoryCache = new Map();
const cacheAdapter = {
  async get(key) {
    return memoryCache.get(key) ?? null;
  },
  async set(key, fetchedAt, data) {
    memoryCache.set(key, { fetchedAt, data });
  },
};

const rb = parseTargetSheetTab("RB", RB_ROWS);
const edge = parseTargetSheetTab("EDGE", EDGE_ROWS);
if (!rb || !edge) throw new Error("Failed to parse seed RB or EDGE board.");

console.log(`Parsed RB=${rb.players.length}, EDGE=${edge.players.length}`);
const { boards, report } = await enrichTargetsWithPff([rb, edge], cacheAdapter, {
  maxLiveTeamFetches: Infinity,
});

const out = {
  source: "seed",
  attribution: "Dub'd Up Huskies community target sheets (seed preview)",
  syncedAt: new Date().toISOString(),
  boards,
};

await writeFile("src/data/portal-targets-seed.json", JSON.stringify(out, null, 2) + "\n", "utf8");
console.log("PFF report:", JSON.stringify(report, null, 2));
