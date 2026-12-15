const fs = require('fs')
const path = require('path')
const { imagePath, zipPath } = require('../config/path')
const { retentionHours } = require('../config/cleanup')
const JSONDB = require('./jsonDb')

const rootDir = path.join(__dirname, '..')

// 统计目录/文件占用，用于日志
async function sizeOf(target) {
  try {
    const stat = await fs.promises.stat(target)
    if (stat.isFile()) return stat.size
    const entries = await fs.promises.readdir(target, { withFileTypes: true })
    let total = 0
    for (const entry of entries) {
      total += await sizeOf(path.join(target, entry.name))
    }
    return total
  } catch (e) {
    return 0
  }
}

async function remove(target) {
  try {
    await fs.promises.rm(target, { recursive: true, force: true })
    return true
  } catch (e) {
    console.error(`清理失败 ${target}:`, e.message)
    return false
  }
}

/**
 * 删除超过保留期的历史产物
 * - 按 myDataBase.json 里的 dateTime 判断任务是否过期
 * - 删除 public/images/<taskId> 目录与 public/zip/<taskId>.zip，再删数据库记录
 * - 顺带清理 public/zip 下没有对应任务记录、且已过期的孤儿压缩包
 * 注意：public/images 下没有数据库记录的目录不会动，避免误删手工放进去的文件
 *
 * @param {{retentionHours?: number}} options
 * @returns {Promise<{scanned:number, removed:number, failed:number, freedMB:string, orphanZip:number}>}
 */
async function cleanOldTasks(options = {}) {
  const hours = Number(options.retentionHours) || retentionHours
  const deadline = Date.now() - hours * 60 * 60 * 1000

  let taskList = {}
  try {
    taskList = (await JSONDB.getAllData()) || {}
  } catch (e) {
    console.error('读取任务列表失败:', e.message)
    return { scanned: 0, removed: 0, failed: 0, freedMB: '0', orphanZip: 0 }
  }

  const taskIds = Object.keys(taskList)
  const result = { scanned: taskIds.length, removed: 0, failed: 0, freedMB: '0', orphanZip: 0 }
  let freedBytes = 0
  const alive = new Set()

  for (const taskId of taskIds) {
    const created = Number(taskList[taskId] && taskList[taskId].dateTime) || 0
    if (!created || created >= deadline) {
      alive.add(taskId)
      continue
    }

    const imageDir = path.join(rootDir, imagePath, taskId)
    const zipFile = path.join(rootDir, zipPath, `${taskId}.zip`)
    const before = (await sizeOf(imageDir)) + (await sizeOf(zipFile))

    const dirOk = await remove(imageDir)
    const zipOk = await remove(zipFile)

    if (dirOk && zipOk) {
      try {
        await JSONDB.deleteTask(taskId)
        result.removed++
        freedBytes += before
      } catch (e) {
        result.failed++
        console.error(`删除任务记录失败 ${taskId}:`, e.message)
      }
    } else {
      result.failed++
    }
  }

  // 孤儿压缩包：没有任务记录、且文件本身已超过保留期
  try {
    const zipDir = path.join(rootDir, zipPath)
    const files = await fs.promises.readdir(zipDir).catch(() => [])
    for (const file of files) {
      if (!file.endsWith('.zip')) continue
      const taskId = file.slice(0, -4)
      if (alive.has(taskId)) continue
      if (taskList[taskId]) continue
      const full = path.join(zipDir, file)
      const stat = await fs.promises.stat(full).catch(() => null)
      if (!stat || stat.mtimeMs >= deadline) continue
      if (await remove(full)) {
        result.orphanZip++
        freedBytes += stat.size
      }
    }
  } catch (e) {
    console.error('清理孤儿压缩包失败:', e.message)
  }

  result.freedMB = (freedBytes / 1024 / 1024).toFixed(1)
  return result
}

module.exports = cleanOldTasks