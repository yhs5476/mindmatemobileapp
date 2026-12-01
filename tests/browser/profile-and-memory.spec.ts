import { test, expect } from '@playwright/test';

test('memory progress is read-only and profile changes survive a conflicting edit', async ({page}) => {
  let count = 3;
  let profile = {user_name:'시험 계정', robot_name:'시험 로봇', persona:'짧은 답변', version:'a'.repeat(64)};
  const writes: string[] = [];
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice('/api/v1/'.length);
    if (req.method() !== 'GET') writes.push(path);
    let data: unknown = [];
    if (path === 'auth') data = {authenticated:true, defaultAvailable:false};
    if (path === 'profile') data = {userId:'fixture', userName:profile.user_name, robotName:profile.robot_name};
    if (path === 'capabilities') data = {schemaAvailable:true, facts:true, memoryPending:true, profileEdit:true};
    if (path === 'memory-pending') data = {pending_count:count, batch_size:5};
    if (path === 'profile/preferences') {
      if (req.method() === 'PATCH') {
        const {expected_version, ...fields} = req.postDataJSON();
        if (expected_version !== profile.version)
          return route.fulfill({status:409,json:{success:false,message:'다른 기기에서 프로필을 수정했습니다.'}});
        profile = {...fields, version:'c'.repeat(64)};
      }
      data = profile;
    }
    await route.fulfill({json:{success:true,data}});
  });
  await page.goto('/');
  await expect(page.getByText('정리 대기 3/5')).toBeVisible();
  await expect(page.getByText('대화 2회 후 정리')).toBeVisible();
  count = 5;
  await page.getByRole('button',{name:'기억 새로고침'}).click();
  await expect(page.getByText('정리 기준 도달')).toBeVisible();
  expect(writes).toEqual([]);

  await page.getByRole('button',{name:'설정',exact:true}).click();
  await page.getByRole('button',{name:'프로필 수정'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('사용자 호칭')).toHaveValue('시험 계정');
  profile = {...profile, persona:'새 말투', version:'b'.repeat(64)};
  await dialog.getByLabel('사용자 호칭').fill('새 호칭');
  await dialog.getByRole('button',{name:'저장',exact:true}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button',{name:'최신 프로필 불러오기'}).click();
  await expect(dialog.getByLabel('답변 말투')).toHaveValue('새 말투');
  await dialog.getByLabel('사용자 호칭').fill('새 호칭');
  await dialog.getByLabel('로봇 이름').fill('새 로봇');
  await dialog.getByLabel('답변 말투').fill('간결한 존댓말');
  await dialog.getByRole('button',{name:'저장',exact:true}).click();
  await expect(page.getByRole('heading',{name:'새 호칭'})).toBeVisible();
  expect(profile).toMatchObject({user_name:'새 호칭', robot_name:'새 로봇', persona:'간결한 존댓말'});
  expect(writes).toEqual(['profile/preferences','profile/preferences']);
});
