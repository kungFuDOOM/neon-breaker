import { describe, expect, it } from 'vitest';
import { createGameState } from './combat';
import { getFighterDef, ROSTER_ORDER } from './fighters';
import {
  cycleStageId,
  getArcadeStageForOpponent,
  getHomeStageForFighter,
  getStageDef,
  resolveStageId,
  STAGE_LIST,
  STAGE_ORDER,
  STAGES,
} from './stages';

const stageBackdropFiles = import.meta.glob('../../public/sprites/stage_*.webp');

describe('Home stages & Arcade stage routing', () => {
  it('assigns every fighter in ROSTER_ORDER a unique homeStageId present in STAGE_ORDER', () => {
    expect(ROSTER_ORDER.length).toBe(10);
    expect(STAGE_ORDER.length).toBe(10);
    expect(STAGE_LIST.length).toBe(10);

    const seenStages = new Set<string>();
    for (const fighterId of ROSTER_ORDER) {
      const def = getFighterDef(fighterId);
      expect(STAGE_ORDER).toContain(def.homeStageId);
      expect(seenStages.has(def.homeStageId)).toBe(false);
      seenStages.add(def.homeStageId);

      const stageDef = getStageDef(def.homeStageId);
      expect(stageDef.homeFighterId).toBe(fighterId);
      expect(getHomeStageForFighter(fighterId)).toBe(def.homeStageId);
    }
    expect(seenStages.size).toBe(ROSTER_ORDER.length);
  });

  it('has all 10 stage backdrop image files present in public/sprites/', () => {
    for (const stage of STAGE_LIST) {
      const expectedKey = '../../public/' + stage.imageFile;
      expect(expectedKey in stageBackdropFiles, 'Missing stage backdrop: ' + stage.imageFile).toBe(true);
    }
    expect(getHomeStageForFighter('volt')).toBe('voltaic_turbine');
    expect(getHomeStageForFighter('hana')).toBe('glacier_sanctum');
    expect(getHomeStageForFighter('rexx')).toBe('kyoto_night_market');
    expect(getStageDef('voltaic_turbine').homeFighterId).toBe('volt');
    expect(getStageDef('glacier_sanctum').homeFighterId).toBe('hana');
    expect(getStageDef('kyoto_night_market').homeFighterId).toBe('rexx');
  });

  it('sets each Arcade ladder opponent match to that opponent homeStageId', () => {
    for (const opponentId of ROSTER_ORDER) {
      const expectedStage = getFighterDef(opponentId).homeStageId;
      expect(getArcadeStageForOpponent(opponentId)).toBe(expectedStage);

      const state = createGameState('kael', opponentId, { mode: 'arcade' });
      expect(state.stageId).toBe(expectedStage);
    }
  });

  it('cycles cleanly across all 10 stages and resolves unknown stage IDs safely', () => {
    let cur = STAGE_ORDER[0];
    for (let i = 1; i <= STAGE_ORDER.length; i++) {
      cur = cycleStageId(cur, 1);
      expect(cur).toBe(STAGE_ORDER[i % STAGE_ORDER.length]);
    }
    expect(cycleStageId(STAGE_ORDER[0], -1)).toBe(STAGE_ORDER[STAGE_ORDER.length - 1]);
    expect(resolveStageId('crimson_citadel')).toBe('crimson_citadel');
    expect(resolveStageId('voltaic_turbine')).toBe('voltaic_turbine');
    expect(resolveStageId('glacier_sanctum')).toBe('glacier_sanctum');
    expect(resolveStageId('kyoto_night_market')).toBe('kyoto_night_market');
    expect(resolveStageId('not_a_real_stage')).toBe('neon_rooftop');
    expect(Object.keys(STAGES).length).toBe(10);
  });
});
