var express = require('express');
var router = express.Router();
const formidable = require("formidable");
const saveFile = require("../utils/saveFile");
const {v4: uuidv4} = require('uuid')
const {getTaskList} = require("../utils/jsonDb");
const {zipPath, imagePath} = require("../config/path");
const path = require("path");
const packDir = require("../utils/pack");
const cleanOldTasks = require("../utils/cleanOldTasks");
const saveFileSingle = require("../utils/saveFileSingle");

/* GET home page. */
router.get('/', function(req, res, next) {
  res.render('index', { title: 'Express' });
});


// 上传图片列表
router.post('/upload', async function (req, res, next) {
  let filesList = []
  let form = new formidable.IncomingForm();
  form.keepExtensions = true;
  form.on('file', function (filed, file) {
    // console.log(filed)
    filesList.push(file);
  });
  form.parse(req, async function (err, filed) {
    console.log(filed)
    if (!err) {
      if (filesList && filesList.length) {
        // 遍历文件，复制到public/images目录下
        const id = filed.taskId[0];
        try {
          const result = await saveFile(id, filesList, filed)
          res.send({
            code: 0,
            data: result
          })
        } catch (e) {
          console.log('上传处理失败:', e)
          res.send({
            code: -1,
            data: (e && e.message) || '处理失败'
          })
        }
        filesList = null
        form = null
      } else {
        res.send({
          code: -1,
          data: '没有文件'
        })
      }
    } else {
      console.log(err)
    }
  })
})
router.get('/getTaskList', async function (req, res, next) {
  const taskId = req.query.taskId;
  const result = await getTaskList(taskId)
  res.send({
    code: 0,
    data: result
  })
})
// 打包下载
router.get('/downloadAll', async function (req, res, next) {
  const taskId = req.query.taskId;
  // 执行打包
  try {
    const inputPath = path.join(__dirname, '../', `${imagePath}/${taskId}`)
    const outputPath = path.join(__dirname, '../', `${zipPath}/${taskId}.zip`)
    const result = await packDir(inputPath, outputPath)
    const downloadUrl = result.split('public').at(-1)
    res.send({
      code: 0,
      data: downloadUrl
    })
  } catch (e) {
    console.log(e)
    res.send({
      code: -1,
      data: '打包失败'
    })
  }
})

// 删除旧的任务（手动触发，定时任务见 bin/www）
router.get('/deleteOldTask', async function (req, res, next) {
  try {
    const hours = req.query.hours ? Number(req.query.hours) : undefined
    const result = await cleanOldTasks({ retentionHours: hours })
    console.log('手动清理完成:', result)
    res.send({
      code: 0,
      data: result.removed === 0 && result.orphanZip === 0
        ? `没有过期任务（扫描 ${result.scanned} 条）`
        : `已删除 ${result.removed} 个任务、${result.orphanZip} 个孤儿压缩包，释放 ${result.freedMB}MB`
    })
  } catch (e) {
    console.log(e)
    res.send({
      code: -1,
      data: '清理失败'
    })
  }
})

// 单张图片压缩，压缩后下载
router.post('/compress', async function (req, res, next) {
  let filesList = []
  let form = new formidable.IncomingForm();
  form.keepExtensions = true;
  form.on('file', function (filed, file) {
    // console.log(filed)
    filesList.push(file);
  });
  form.parse(req, async function (err, filed) {
    console.log(filed)
    if (!err) {
      if (filesList && filesList.length) {
        // 遍历文件，复制到public/images目录下
        if (filesList.length > 1) {
          res.send({
            code: -1,
            data: '请上传单张图片'
          })
          return
        }
        const id = uuidv4();
        try {
          const result = await saveFileSingle(id, filesList[0], filed)
          if (filed.responseType === 'json') {
            res.send({
              code: 0,
              data: result
            })
          } else {
            let url = result.url
            url = url.split('?')[0]
            // 从url中解析文件名称
            const fileName = url.split('\\').pop().split('/').pop()
            res.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`)
            res.sendFile(path.join(__dirname, '../public', url))
          }
        } catch (e) {
          console.log('单张压缩失败:', e)
          res.send({
            code: -1,
            data: (e && e.message) || '处理失败'
          })
        }
      } else {
        res.send({
          code: -1,
          data: '没有文件'
        })
      }
    } else {
      console.log(err)
    }
    form = null
    filesList = null
  })
})
module.exports = router;
