
const prisma = require("../config/prisma");

// Update business settings
const updateSettings = async (req, res) => {
  try {
    const {
      businessName,
      businessTagLine,
      photo,
      location,
      tin,
      email,
      telephone,
      currency
    } = req.body;

    // Find existing settings
    const existingSettings = await prisma.businessSettings.findFirst();

    // Check if settings are the same
    if (existingSettings) {
      const isUnchanged =
        existingSettings.businessName === businessName &&
        existingSettings.businessTagLine === businessTagLine &&
        existingSettings.photo === photo &&
        existingSettings.location === location &&
        existingSettings.tin === tin &&
        existingSettings.email === email &&
        existingSettings.telephone === telephone &&
        existingSettings.currency === currency;

      if (isUnchanged) {
        return res.status(400).json({
          status: {
            returnCode: 400,
            returnMessage: "No changes detected in settings"
          }
        });
      }
    }

    const settingsData = {
      businessName,
      businessTagLine,
      photo,
      location,
      tin,
      email,
      telephone,
      currency,
      updatedAt: new Date()
    };

    let result;
    if (existingSettings) {
      // Update existing settings
      result = await prisma.businessSettings.update({
        where: { id: existingSettings.id },
        data: settingsData
      });
    } else {
      // Create new settings
      result = await prisma.businessSettings.create({
        data: settingsData
      });
    }

    res.status(200).json({
      status: {
        returnCode: 200,
        returnMessage: "Settings updated successfully"
      },
      data: result
    });
  } catch (error) {
    console.error('Error updating settings:', error);
    res.status(500).json({
      status: {
        returnCode: 500,
        returnMessage: "Internal server error"
      },
      error: error.message
    });
  }
};

// Get business settings
const viewSettings = async (req, res) => {
  try {
    const settings = await prisma.businessSettings.findFirst();
    
    if (!settings) {
      return res.status(404).json({
        status: {
          returnCode: 404,
          returnMessage: "No settings found"
        }
      });
    }

    res.status(200).json({
      status: {
        returnCode: 200,
        returnMessage: "Settings retrieved successfully"
      },
      data: settings
    });
  } catch (error) {
    console.error('Error fetching settings:', error);
    res.status(500).json({
      status: {
        returnCode: 500,
        returnMessage: "Internal server error"
      },
      error: error.message
    });
  }
};

module.exports = {
  updateSettings,
  viewSettings
};
    