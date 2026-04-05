const path = require('path');
const { all, get, run } = require('../database/db');

function sanitizeFilename(name) {
  const safe = path.basename(name || 'save.dat').replace(/[\r\n\"]/g, '_');
  return safe.length ? safe : 'save.dat';
}

async function listSaves(req, res, next) {
  try {
    const saves = await all(
      `
      SELECT id, filename, size, updated_at, created_at
      FROM saves
      WHERE user_id = ?
      ORDER BY created_at DESC
      `,
      [req.user.id]
    );

    return res.status(200).json(saves);
  } catch (error) {
    return next(error);
  }
}

async function uploadSave(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const filename = sanitizeFilename(req.file.originalname);
    const fileBuffer = req.file.buffer;
    const size = req.file.size;

    const result = await run(
      'INSERT INTO saves (user_id, filename, data, size) VALUES (?, ?, ?, ?)',
      [req.user.id, filename, fileBuffer, size]
    );

    const inserted = await get(
      'SELECT id, filename, size, updated_at FROM saves WHERE id = ? AND user_id = ?',
      [result.id, req.user.id]
    );

    return res.status(201).json({
      message: 'Save uploaded successfully',
      save: inserted,
    });
  } catch (error) {
    return next(error);
  }
}

async function downloadSave(req, res, next) {
  try {
    const saveId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(saveId) || saveId <= 0) {
      return res.status(404).json({ message: 'Save not found' });
    }

    const save = await get('SELECT id, user_id, filename, data, size FROM saves WHERE id = ?', [saveId]);

    if (!save) {
      return res.status(404).json({ message: 'Save not found' });
    }

    if (save.user_id !== req.user.id) {
      return res.status(404).json({ message: 'Save not found' });
    }

    const filename = sanitizeFilename(save.filename);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', save.size);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    return res.status(200).send(save.data);
  } catch (error) {
    return next(error);
  }
}

async function deleteSave(req, res, next) {
  try {
    const saveId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(saveId) || saveId <= 0) {
      return res.status(404).json({ message: 'Save not found' });
    }

    const save = await get('SELECT id, user_id FROM saves WHERE id = ?', [saveId]);

    if (!save) {
      return res.status(404).json({ message: 'Save not found' });
    }

    if (save.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    await run('DELETE FROM saves WHERE id = ? AND user_id = ?', [saveId, req.user.id]);

    return res.status(200).json({ message: 'Save deleted successfully' });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listSaves,
  uploadSave,
  downloadSave,
  deleteSave,
};
